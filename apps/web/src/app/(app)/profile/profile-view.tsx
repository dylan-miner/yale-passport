"use client";

import { useActionState, useState, useTransition } from "react";
import { signOut } from "@/app/actions/auth";
import {
  setConsent,
  updateProfile,
  type ProfileFormState,
} from "@/app/actions/profile";
import { CONSENT_COPY } from "@/lib/consents";
import {
  CONSENT_KEYS,
  CONTACT_SHARING_KEYS,
  PRIVACY_KEYS,
  type Consent,
  type ConsentKey,
  type Profile,
  type WorkEntry,
} from "@/lib/types";
import { Button, Card, Field, Input, Select, Toggle } from "@/components/ui";
import { PhotoField } from "@/components/avatar-upload";

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

// Short labels for the one-line "What connections can see" row.
const SHARE_LABELS: Partial<Record<ConsentKey, string>> = {
  email_intros: "Email",
  share_phone: "Phone",
  share_linkedin: "LinkedIn",
};

function ConsentEditor({
  consents,
  keys,
  shareKeys,
}: {
  consents: Consent[];
  keys: readonly ConsentKey[];
  shareKeys?: readonly ConsentKey[];
}) {
  const map = new Map(consents.map((c) => [c.key, c.granted]));
  const [values, setValues] = useState<Record<ConsentKey, boolean>>(
    () =>
      Object.fromEntries(
        CONSENT_KEYS.map((k) => [k, map.get(k) ?? false]),
      ) as Record<ConsentKey, boolean>,
  );
  const [pending, startTransition] = useTransition();

  const update = (key: ConsentKey, granted: boolean) => {
    setValues((v) => ({ ...v, [key]: granted }));
    startTransition(async () => {
      const result = await setConsent(key, granted);
      if (result?.error) {
        setValues((v) => ({ ...v, [key]: !granted }));
      }
    });
  };

  return (
    <Card className="px-6 py-2">
      {keys.map((key) => {
        const copy = CONSENT_COPY[key];
        return (
          <div
            key={key}
            className="flex items-start justify-between gap-4 border-b border-line-soft py-4 last:border-0"
          >
            <div>
              <p className="text-sm font-semibold text-ink">{copy.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">
                {copy.body}
              </p>
            </div>
            <Toggle
              checked={values[key]}
              disabled={pending}
              onChange={(next) => update(key, next)}
            />
          </div>
        );
      })}
      {shareKeys && shareKeys.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
          <p className="text-sm font-semibold text-ink">What connections can see</p>
          {/* Phones: 3 equal columns, label above switch, so all three stay on
              one line. sm+: label beside switch. */}
          <div className="grid w-full grid-cols-3 gap-3 sm:flex sm:w-auto sm:items-center sm:gap-x-5">
            {shareKeys.map((key) => (
              <span
                key={key}
                className="flex flex-col items-start gap-1.5 text-xs text-ink-soft sm:flex-row sm:items-center sm:gap-2"
              >
                {SHARE_LABELS[key] ?? CONSENT_COPY[key].title}
                <Toggle
                  checked={values[key]}
                  disabled={pending}
                  onChange={(next) => update(key, next)}
                />
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export function ProfileView({
  profile,
  consents,
}: {
  profile: Profile;
  consents: Consent[];
}) {
  const [state, formAction, pending] = useActionState(updateProfile, {
    error: undefined,
  } as ProfileFormState);
  const [editing, setEditing] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    profile.avatar_path ? `/api/avatar/${profile.id}` : null,
  );
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [workHistory, setWorkHistory] = useState<WorkEntry[]>(
    profile.work_history ?? [],
  );

  const updateWorkEntry = (i: number, patch: Partial<WorkEntry>) =>
    setWorkHistory((rows) =>
      rows.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    );

  const uploadAvatar = async (blob: Blob) => {
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const fd = new FormData();
      fd.set("file", blob, "avatar.jpg");
      const res = await fetch("/api/profile/avatar", {
        method: "POST",
        body: fd,
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        setAvatarError(body?.error ?? "Upload failed — try again.");
        return;
      }
      // Cache-bust: same route URL would otherwise keep the old image.
      setAvatarUrl(`/api/avatar/${profile.id}?v=${Date.now()}`);
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      if (res.ok) setAvatarUrl(null);
      else setAvatarError("Couldn't remove the photo — try again.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const defaultList = (list: string[]) => (list ?? []).join(", ");
  const directoryVisible =
    consents.find((c) => c.key === "directory_visibility")?.granted ?? false;
  const openTo = profile.networking_goals[0] ?? "thoughtful connections";
  const bioBits = [
    profile.role_title || profile.company
      ? `${[profile.role_title, profile.company].filter(Boolean).join(" at ")}.`
      : null,
    profile.availability_text
      ? `Usually free ${profile.availability_text.toLowerCase().replace(/^usually\s+/i, "")}.`
      : null,
    profile.interests.length
      ? `Into ${profile.interests.slice(0, 4).join(", ")}.`
      : null,
  ].filter(Boolean);

  return (
    <section className="mx-auto max-w-[1240px] px-5 py-10 lg:px-10 lg:py-16">
      {/* Member block — portrait + identity, per the prototype */}
      {/* Photo left, identity right at every width; both scale down together */}
      <div className="grid grid-cols-[auto_1fr] gap-4 sm:gap-6 lg:grid-cols-[360px_1fr] lg:gap-8">
        {/* Portrait keeps a 4:5 shape below lg (a full-width strip cropped faces) */}
        <div className="relative aspect-[4/5] w-28 self-start overflow-hidden rounded-2xl bg-gradient-to-br from-[#bd9b7e] via-[#756251] to-[#153b5a] sm:w-44 sm:rounded-[28px] md:w-56 lg:aspect-auto lg:h-[440px] lg:w-auto">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarUrl}
              alt={profile.full_name}
              className="h-full w-full object-cover object-top"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-yale to-yale-night font-display text-3xl font-semibold text-white/90 md:text-6xl">
              {initials(profile.full_name)}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col justify-center">
          <p className="eyebrow">Member profile</p>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3 sm:gap-4">
            <h1 className="font-display text-3xl leading-none sm:text-4xl md:text-5xl lg:text-7xl">
              {profile.full_name}{" "}
              <span className="text-yale">
                &rsquo;{String(profile.grad_year).slice(-2)}
              </span>
            </h1>
            <button
              onClick={() => setEditing(!editing)}
              className="shrink-0 rounded-full border border-[#173b5d]/25 px-5 py-3 text-sm font-semibold"
            >
              {editing ? "Done" : "Edit profile"}
            </button>
          </div>
          <p className="mt-3 text-base text-[#5d7488] sm:mt-4 sm:text-lg">
            {profile.current_city}
            {(profile.industry || profile.role_title) &&
              ` · ${profile.role_title ?? profile.industry}`}
          </p>
          <span className="mt-5 w-fit rounded-full bg-[#efe1b8] px-4 py-2 text-sm font-semibold">
            Open to {openTo}
          </span>
          {bioBits.length > 0 && (
            <p className="mt-4 max-w-2xl text-base leading-7 sm:mt-6 sm:text-lg sm:leading-8">
              {bioBits.join(" ")}
            </p>
          )}
          <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-soft">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5">
              <path d="M12 3l8 3v6c0 4.4-3.4 7.6-8 9-4.6-1.4-8-4.6-8-9V6l8-3Z" />
            </svg>
            {directoryVisible
              ? "Visible to verified Yale alumni"
              : "Hidden from the directory — toggle below to be discoverable"}
          </p>
        </div>
      </div>

      {/* Identity strip — eyebrow + serif values, hairline rules */}
      <div className="mt-10 grid border-y border-[#173b5d]/15 md:grid-cols-3">
        <div className="border-b border-[#173b5d]/10 p-6 pl-0 md:border-b-0 md:border-r">
          <p className="eyebrow">Yale</p>
          <p className="mt-3 font-display text-xl">
            Class of {profile.grad_year} · {profile.home_city}
          </p>
        </div>
        <div className="border-b border-[#173b5d]/10 p-6 md:border-b-0 md:border-r">
          <p className="eyebrow">Work</p>
          <p className="mt-3 font-display text-xl">
            {[profile.role_title, profile.company]
              .filter(Boolean)
              .join(" at ") ||
              profile.industry ||
              "—"}
          </p>
        </div>
        <div className="p-6">
          <p className="eyebrow">Interests</p>
          <p className="mt-3 font-display text-xl">
            {profile.interests.length
              ? profile.interests.slice(0, 4).join(" · ")
              : "—"}
          </p>
        </div>
      </div>

      {/* Career — LinkedIn-style progression, newest first */}
      {workHistory.length > 0 && (
        <section className="mt-12">
          <p className="eyebrow">Career</p>
          <div className="mt-2">
            {workHistory.map((w, i) => (
              <div
                key={i}
                className="flex items-baseline justify-between gap-4 border-b border-[#173b5d]/10 py-4 last:border-b-0"
              >
                <div className="min-w-0">
                  <p className="font-display text-xl leading-snug">
                    {w.title}
                    {w.company && (
                      <span className="text-[#5d7488]"> · {w.company}</span>
                    )}
                  </p>
                </div>
                <p className="shrink-0 text-sm text-ink-soft">
                  {w.start_year ?? "—"} — {w.end_year ?? "Present"}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Edit area */}
      {editing && (
        <div className="mt-8 flex flex-col gap-6">
          <Card className="p-6">
            <h2 className="mb-4 font-display text-lg font-semibold">
              Profile photo
            </h2>
            <PhotoField
              name={profile.full_name}
              currentUrl={avatarUrl}
              onPick={uploadAvatar}
              onRemove={removeAvatar}
              busy={avatarBusy}
            />
            {avatarError && (
              <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
                {avatarError}
              </p>
            )}
          </Card>

          <form action={formAction}>
            <Card className="p-6">
              <h2 className="mb-4 font-display text-lg font-semibold">
                Details
              </h2>
              <div className="flex flex-col gap-6">
                <section className="flex flex-col gap-4">
                  <p className="border-b border-line-soft pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                    Identity
                  </p>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Full name">
                      <Input name="full_name" required defaultValue={profile.full_name} />
                    </Field>
                    <Field label="Grad year">
                      <Input
                        name="grad_year"
                        type="number"
                        required
                        defaultValue={profile.grad_year}
                      />
                    </Field>
                    <Field label="Pronouns" hint="Optional — used by the concierge">
                      <Select name="pronouns" defaultValue={profile.pronouns ?? ""}>
                        <option value="">Prefer not to say</option>
                        <option value="she/her">she/her</option>
                        <option value="he/him">he/him</option>
                        <option value="they/them">they/them</option>
                      </Select>
                    </Field>
                  </div>
                </section>

                <section className="flex flex-col gap-4">
                  <p className="border-b border-line-soft pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                    Contact
                  </p>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Personal email">
                      <Input
                        name="personal_email"
                        type="email"
                        defaultValue={profile.personal_email ?? ""}
                      />
                    </Field>
                    <Field label="Phone">
                      <Input name="phone_e164" defaultValue={profile.phone_e164 ?? ""} />
                    </Field>
                  </div>
                </section>

                <section className="flex flex-col gap-4">
                  <p className="border-b border-line-soft pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                    Location
                  </p>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Home city">
                      <Input name="home_city" required defaultValue={profile.home_city} />
                    </Field>
                    <Field label="Current city">
                      <Input
                        name="current_city"
                        required
                        defaultValue={profile.current_city}
                      />
                    </Field>
                  </div>
                </section>

                <section className="flex flex-col gap-4">
                  <p className="border-b border-line-soft pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                    Work
                  </p>
                  <div className="grid grid-cols-3 gap-4">
                    <Field label="Industry">
                      <Input name="industry" defaultValue={profile.industry ?? ""} />
                    </Field>
                    <Field label="Company">
                      <Input name="company" defaultValue={profile.company ?? ""} />
                    </Field>
                    <Field label="Role">
                      <Input name="role_title" defaultValue={profile.role_title ?? ""} />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="LinkedIn">
                      <Input name="linkedin_url" defaultValue={profile.linkedin_url ?? ""} />
                    </Field>
                    <Field label="Portfolio">
                      <Input name="portfolio_url" defaultValue={profile.portfolio_url ?? ""} />
                    </Field>
                  </div>

                  <div className="flex flex-col gap-3">
                    <p className="text-xs font-semibold text-ink">
                      Career history{" "}
                      <span className="font-normal text-ink-soft">
                        — newest first, shown on your profile
                      </span>
                    </p>
                    <input
                      type="hidden"
                      name="work_history"
                      value={JSON.stringify(workHistory)}
                    />
                    {workHistory.map((w, i) => (
                      <div
                        key={i}
                        className="grid grid-cols-[1fr_1fr_auto] items-end gap-3"
                      >
                        <Field label={i === 0 ? "Role" : undefined}>
                          <Input
                            aria-label="Role title"
                            placeholder="Product manager"
                            value={w.title}
                            onChange={(e) =>
                              updateWorkEntry(i, { title: e.target.value })
                            }
                          />
                        </Field>
                        <Field label={i === 0 ? "Company" : undefined}>
                          <Input
                            aria-label="Company"
                            placeholder="Acme Corp"
                            value={w.company}
                            onChange={(e) =>
                              updateWorkEntry(i, { company: e.target.value })
                            }
                          />
                        </Field>
                        <div className="flex items-end gap-2">
                          <Field label={i === 0 ? "From" : undefined}>
                            <Input
                              aria-label="Start year"
                              type="number"
                              placeholder="2021"
                              className="w-24"
                              value={w.start_year ?? ""}
                              onChange={(e) =>
                                updateWorkEntry(i, {
                                  start_year: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                })
                              }
                            />
                          </Field>
                          <Field label={i === 0 ? "To" : undefined}>
                            <Input
                              aria-label="End year (blank = present)"
                              type="number"
                              placeholder="Present"
                              className="w-24"
                              value={w.end_year ?? ""}
                              onChange={(e) =>
                                updateWorkEntry(i, {
                                  end_year: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                })
                              }
                            />
                          </Field>
                          <button
                            type="button"
                            aria-label="Remove role"
                            onClick={() =>
                              setWorkHistory((rows) =>
                                rows.filter((_, j) => j !== i),
                              )
                            }
                            className="mb-2.5 text-ink-soft transition-colors hover:text-red-600"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setWorkHistory((rows) => [
                            ...rows,
                            {
                              title: "",
                              company: "",
                              start_year: null,
                              end_year: null,
                            },
                          ])
                        }
                        className="passport-outline"
                      >
                        + Add a role
                      </button>
                    </div>
                  </div>
                </section>

                <section className="flex flex-col gap-4">
                  <p className="border-b border-line-soft pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                    About you
                  </p>
                  <Field label="Interests" hint="Comma-separated">
                    <Input name="interests" defaultValue={defaultList(profile.interests)} />
                  </Field>
                  <Field label="I'm here for" hint="Comma-separated">
                    <Input
                      name="networking_goals"
                      defaultValue={defaultList(profile.networking_goals)}
                    />
                  </Field>
                  <Field label="Typical availability">
                    <Input
                      name="availability_text"
                      defaultValue={profile.availability_text ?? ""}
                    />
                  </Field>
                </section>
              </div>

              {state?.error && (
                <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
                  {state.error}
                </p>
              )}
              {state?.saved && !state.error && (
                <p className="mt-4 rounded-xl bg-affirm-soft px-4 py-3 text-sm text-affirm">
                  Saved — your passport is up to date.
                </p>
              )}

              <div className="mt-5">
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </Card>
          </form>
        </div>
      )}

      <section className="mt-12">
        <p className="eyebrow">Privacy &amp; consent</p>
        <div className="mt-4">
          <ConsentEditor
            consents={consents}
            keys={PRIVACY_KEYS}
            shareKeys={CONTACT_SHARING_KEYS}
          />
        </div>
      </section>

      <form action={signOut} className="mt-10">
        <button type="submit" className="text-link">
          Sign out
        </button>
      </form>
    </section>
  );
}
