import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  Channel,
  DirectoryProfile,
  Event,
  CityResource,
  Profile,
} from "@/lib/types";
import { getOrCreateConciergeConversation, logEngagement } from "./store";
import { draftIntro, requestIntro } from "@/lib/matching";
import { canonicalCity } from "@/lib/location/metros";
import { confirmLocation } from "@/lib/location/lifecycle";

function norm(v: string | null | undefined) {
  return v ? v.trim().toLowerCase() : "";
}

// Fuzzy "does any field match this term". Blank fields are dropped first:
// "" is a substring of every term, so an empty industry used to match any
// search (e.g. industry "Microsoft" matched a profile with no industry).
function anyMatch(term: string, fields: Array<string | null | undefined>) {
  const t = norm(term);
  if (!t) return true;
  return fields
    .map(norm)
    .filter(Boolean)
    .some((h) => h.includes(t) || t.includes(h));
}

function summarize(p: DirectoryProfile) {
  return {
    name: p.full_name,
    class_year: p.grad_year,
    city: p.current_city,
    work:
      [p.role_title, p.company].filter(Boolean).join(" at ") ||
      p.industry ||
      null,
    interests: p.interests,
    networking_goals: p.networking_goals,
    alumni_id: p.id,
    avatar_url: p.avatar_path ? `/api/avatar/${p.id}` : null,
  };
}

// Editable fields the concierge may write to a user's own profile.
const updatable = z.object({
  full_name: z.string().min(1).optional(),
  personal_email: z.email().optional(),
  phone_e164: z.string().optional(),
  home_city: z.string().optional(),
  current_city: z.string().optional(),
  industry: z.string().optional(),
  company: z.string().optional(),
  role_title: z.string().optional(),
  linkedin_url: z.url().optional(),
  portfolio_url: z.url().optional(),
  interests: z.array(z.string()).optional(),
  networking_goals: z.array(z.string()).optional(),
  availability_text: z.string().optional(),
});

// All tools are built per-request with the authenticated user's profile bound
// in. The model cannot write to another profile or read non-consented data —
// every query below goes through consent filters or is scoped to `profile.id`.
export function buildConciergeTools(profile: Profile, channel: Channel) {
  const supabase = createAdminClient();

  // The most recent intro draft the user was shown for this alumni (stored in
  // concierge message meta by the engine), from the last 24 hours.
  async function latestDraft(alumniId: string): Promise<string | null> {
    const conversation = await getOrCreateConciergeConversation(profile.id);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data } = await supabase
      .from("messages")
      .select("meta")
      .eq("conversation_id", conversation.id)
      .eq("sender_type", "concierge")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(30);
    for (const m of data ?? []) {
      const d = (m.meta as { drafts?: Record<string, unknown> } | null)
        ?.drafts?.[alumniId];
      if (typeof d === "string" && d.trim()) return d;
    }
    return null;
  }

  return {
    get_my_profile: tool({
      description:
        "Read the signed-in user's alumni profile (their own data). Use to answer questions about what's on their profile.",
      inputSchema: z.object({}),
      execute: async () => ({
        name: profile.full_name,
        class_year: profile.grad_year,
        email: profile.personal_email,
        phone: profile.phone_e164,
        home_city: profile.home_city,
        current_city: profile.current_city,
        industry: profile.industry,
        company: profile.company,
        role: profile.role_title,
        linkedin: profile.linkedin_url,
        portfolio: profile.portfolio_url,
        interests: profile.interests,
        networking_goals: profile.networking_goals,
        availability: profile.availability_text,
      }),
    }),

    update_profile: tool({
      description:
        "Update fields on the signed-in user's own profile. IMPORTANT: only call this AFTER the user has explicitly confirmed the exact change in a preceding message (e.g. they said yes to your 'should I update X to Y?' offer). Never apply a change the user has not confirmed.",
      inputSchema: z.object({
        fields: updatable,
      }),
      execute: async ({ fields }) => {
        const update = Object.fromEntries(
          Object.entries(fields).filter(([, v]) => v !== undefined),
        );
        if (Object.keys(update).length === 0) {
          return { ok: false, error: "No fields provided." };
        }
        if (typeof update.current_city === "string") {
          update.current_city = canonicalCity(update.current_city as string);
        }
        const cityChanged =
          typeof update.current_city === "string" &&
          norm(update.current_city as string) !== norm(profile.current_city);
        const { data, error } = await supabase
          .from("profiles")
          .update(update)
          .eq("id", profile.id)
          .select(
            "full_name,current_city,industry,company,role_title,interests,networking_goals,availability_text",
          )
          .single();
        if (error) return { ok: false, error: error.message };

        if (cityChanged) {
          await confirmLocation({
            profile,
            city: update.current_city as string,
            kind: "relocation",
            source: channel === "sms" ? "sms" : "manual",
          });
        }
        await logEngagement("profile_updated", profile.id, {
          fields: Object.keys(update),
          channel,
        });
        return { ok: true, updated: update, profile: data };
      },
    }),

    search_alumni: tool({
      description:
        "Search the alumni directory for people matching criteria. Returns only profiles that consented to directory visibility (contact details are never exposed). Use before proposing an introduction.",
      inputSchema: z.object({
        name: z
          .string()
          .optional()
          .describe("person's name — use when the user names someone specific"),
        city: z.string().optional(),
        company: z
          .string()
          .optional()
          .describe(
            "employer or organization, e.g. 'Microsoft' — use for 'works/worked at X'",
          ),
        role: z
          .string()
          .optional()
          .describe("job title or function, e.g. 'software engineer', 'product'"),
        industry: z
          .string()
          .optional()
          .describe("sector, e.g. 'tech', 'finance', 'healthcare' — not a company name"),
        interest: z
          .string()
          .optional()
          .describe("topic to match against interests or networking goals"),
        limit: z.number().int().min(1).max(10).default(5),
      }),
      execute: async ({ name, city, company, role, industry, interest, limit }) => {
        const { data, error } = await supabase
          .from("directory_profiles")
          .select("*")
          .neq("id", profile.id)
          .order("grad_year", { ascending: false });
        if (error) return { ok: false, error: error.message };

        const rows = (data as DirectoryProfile[]).filter((p) => {
          if (name && !norm(p.full_name).includes(norm(name))) return false;
          if (city && canonicalCity(p.current_city) !== canonicalCity(city))
            return false;
          if (company && !anyMatch(company, [p.company])) return false;
          if (role && !anyMatch(role, [p.role_title])) return false;
          // Industry also checks company/role, so a model that passes an
          // employer as "industry" still finds the right person.
          if (
            industry &&
            !anyMatch(industry, [
              p.industry,
              p.company,
              p.role_title,
              ...p.interests,
              ...p.networking_goals,
            ])
          )
            return false;
          if (
            interest &&
            !anyMatch(interest, [...p.interests, ...p.networking_goals])
          )
            return false;
          return true;
        });

        await logEngagement("concierge_tool", profile.id, {
          tool: "search_alumni",
          name,
          city,
          company,
          role,
          industry,
          interest,
          results: rows.length,
        });
        return {
          ok: true,
          count: rows.length,
          alumni: rows.slice(0, limit).map(summarize),
        };
      },
    }),

    list_events: tool({
      description:
        "List upcoming alumni events for a city. Default to the user's current city when not specified.",
      inputSchema: z.object({
        city: z.string().optional(),
        days_ahead: z.number().int().min(1).max(90).default(30),
      }),
      execute: async ({ city, days_ahead }) => {
        const target = canonicalCity(city ?? profile.current_city ?? "");
        // Sanitized for embedding in a PostgREST or() filter (`,` and `()`
        // are delimiters there).
        const orCity = target.replace(/[,()]/g, "");
        const until = new Date(
          Date.now() + days_ahead * 24 * 60 * 60 * 1000,
        ).toISOString();
        const { data, error } = await supabase
          .from("events")
          .select("*")
          .or(`city.ilike.${orCity},is_online.eq.true`)
          .gte("starts_at", new Date().toISOString())
          .lte("starts_at", until)
          // Real YAA listings first so the limit favors them over seed data.
          .order("source", { ascending: false })
          .order("starts_at", { ascending: true })
          .limit(10);
        if (error) return { ok: false, error: error.message };
        await logEngagement("concierge_tool", profile.id, {
          tool: "list_events",
          city: target,
          results: (data as Event[]).length,
        });
        return {
          ok: true,
          city: target,
          events: (data as Event[]).map((e) => ({
            title: e.title,
            when: e.starts_at,
            where: e.is_online ? "Online" : e.venue,
            neighborhood: e.neighborhood,
            about: e.description,
            image_url: e.image_url,
            city: e.city,
            is_online: e.is_online,
            source:
              e.source === "yaa"
                ? "Yale Alumni Association"
                : e.source === "seed"
                  ? "Passport"
                  : `Regional Yale club (${e.source})`,
            register_url: e.url,
          })),
        };
      },
    }),

    list_city_resources: tool({
      description:
        "List local alumni resources (clubs, group chats, career links) for a city.",
      inputSchema: z.object({
        city: z.string().optional(),
      }),
      execute: async ({ city }) => {
        const target = city ?? profile.current_city ?? "";
        const { data, error } = await supabase
          .from("city_resources")
          .select("*")
          .ilike("city", target)
          .limit(10);
        if (error) return { ok: false, error: error.message };
        await logEngagement("concierge_tool", profile.id, {
          tool: "list_city_resources",
          city: target,
          results: (data as CityResource[]).length,
        });
        return {
          ok: true,
          city: target,
          resources: (data as CityResource[]).map((r) => ({
            name: r.name,
            type: r.type,
            url: r.url,
            about: r.description,
          })),
        };
      },
    }),

    draft_intro: tool({
      description:
        "Draft the short note an alumni from search_alumni results will read when deciding whether to accept an introduction to the user. Always call this before propose_match. The draft appears to the user as an editable card. Call it again to revise when the user asks for changes.",
      inputSchema: z.object({
        alumni_id: z.string().describe("alumni_id from a search_alumni result"),
        instructions: z
          .string()
          .optional()
          .describe(
            "The user's requested changes or extra facts about themselves, in their words (e.g. 'mention I study computer science')",
          ),
        exact_text: z
          .string()
          .optional()
          .describe(
            "Only when the user wrote the whole note themselves: their exact wording",
          ),
      }),
      execute: async ({ alumni_id, instructions, exact_text }) => {
        const previous = instructions
          ? ((await latestDraft(alumni_id)) ?? undefined)
          : undefined;
        const result = await draftIntro({
          initiator: profile,
          alumniId: alumni_id,
          instructions,
          previous,
          exactText: exact_text,
        });
        if (!result.ok) return result;
        await logEngagement("concierge_tool", profile.id, {
          tool: "draft_intro",
          counterpart: alumni_id,
          revised: Boolean(instructions || exact_text),
        });
        return {
          ok: true,
          alumni: [summarize(result.counterpart)],
          counterpart_first_name: result.counterpart.full_name.split(" ")[0],
          draft: result.pitch,
          next_step:
            "The user sees this draft in an editable card under your reply — do not quote or repeat any of it. Tell them briefly this is what the person will see, and that they can edit it there and press Send, or tell you what to change. Do not call propose_match until they approve it in a later message.",
        };
      },
    }),

    propose_match: tool({
      description:
        "Send the introduction request using the latest draft_intro draft for that alumni. Only call after the user saw that draft in an earlier message and explicitly approved it (e.g. 'looks good, send it'). Creates a double opt-in request: the introduction only proceeds if the counterpart also accepts.",
      inputSchema: z.object({
        alumni_id: z.string().describe("alumni_id from a search_alumni result"),
      }),
      execute: async ({ alumni_id }) => {
        // Server-side lookup, so what gets sent is exactly the text the user
        // reviewed — never a paraphrase from the model.
        const note = await latestDraft(alumni_id);
        if (!note) {
          return {
            ok: false,
            message:
              "No draft for this person yet — call draft_intro and let the user review it first.",
          };
        }
        const result = await requestIntro({
          initiator: profile,
          alumniId: alumni_id,
          channel,
          // Asking the concierge for an intro is itself the explicit request —
          // the counterpart still opts in explicitly at accept time.
          emailConsent: true,
          note,
        });
        if (!result.ok) return result;
        return {
          ok: true,
          counterpart_first_name: result.counterpartName.split(" ")[0],
          message: result.message,
        };
      },
    }),
  };
}
