"use client";

import { useActionState, useState, useTransition } from "react";
import Image from "next/image";
import { signOut } from "@/app/actions/auth";
import {
  setConsent,
  updateProfile,
  type ProfileFormState,
} from "@/app/actions/profile";
import { CONSENT_COPY } from "@/lib/consents";
import { cityPhoto } from "@/lib/city-photos";
import {
  CONSENT_KEYS,
  CONTACT_SHARING_KEYS,
  PRIVACY_KEYS,
  type Consent,
  type ConsentKey,
  type Profile,
} from "@/lib/types";
import { Button, Card, Eyebrow, Field, Input, Select, Toggle } from "@/components/ui";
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

function ConsentEditor({
  consents,
  keys,
  allOffHint,
}: {
  consents: Consent[];
  keys: readonly ConsentKey[];
  allOffHint?: string;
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
      {allOffHint && keys.every((k) => !values[k]) && (
        <p className="mb-3 mt-1 rounded-xl bg-gold-soft/50 px-4 py-2.5 text-xs leading-relaxed text-ink">
          {allOffHint}
        </p>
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
    <div className="mx-auto flex max-w-4xl flex-col gap-8">
      {/* Editorial membership block */}
      <div className="grid grid-cols-[auto_1fr] items-start gap-4 sm:gap-6 md:grid-cols-[18rem_1fr]">
        {/* Photo block — compact portrait on small screens, full column on md+ */}
        <div className="relative aspect-[4/5] w-24 overflow-hidden rounded-2xl bg-yale shadow-sm sm:w-32 md:w-auto md:rounded-3xl">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={avatarUrl}
              alt={profile.full_name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-yale to-yale-night font-display text-3xl font-semibold text-white/90 md:text-6xl">
              {initials(profile.full_name)}
            </div>
          )}
        </div>

        <div>
          <Eyebrow>Your Yale story</Eyebrow>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl md:text-5xl">
              {profile.full_name}{" "}
              <span className="text-yale">
                &rsquo;{String(profile.grad_year).slice(-2)}
              </span>
            </h1>
            <Button
              variant={editing ? "ghost" : "primary"}
              size="sm"
              onClick={() => setEditing(!editing)}
              className="shrink-0"
            >
              {editing ? "Done editing" : "Edit profile"}
            </Button>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-soft">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
              <path d="M12 21s-7-5.1-7-11a7 7 0 1 1 14 0c0 5.9-7 11-7 11Z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            {profile.current_city}
            {(profile.industry || profile.role_title) &&
              ` · ${profile.role_title ?? profile.industry}`}
          </p>
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-gold-soft px-3.5 py-1.5 text-xs font-medium text-ink">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5 text-gold">
              <circle cx="8" cy="8" r="3.2" />
              <circle cx="16.5" cy="9.5" r="2.6" />
              <path d="M3.5 19c.6-3 2.4-4.6 4.5-4.6s3.9 1.6 4.5 4.6M14 15.4c2.6.1 4.4 1.6 5 4" />
            </svg>
            Open to {openTo}
          </span>
          {bioBits.length > 0 && (
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink">
              {bioBits.join(" ")}
            </p>
          )}
          <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-soft">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5">
              <path d="M12 3l8 3v6c0 4.4-3.4 7.6-8 9-4.6-1.4-8-4.6-8-9V6l8-3Z" />
            </svg>
            {directoryVisible
              ? "Visible to verified Yale alumni"
              : "Hidden from the directory — toggle below to be discoverable"}
          </p>
        </div>
      </div>

      {/* Identity strip — editorial columns with hairline rules, no box */}
      <div className="border-y border-line-soft sm:grid sm:grid-cols-3 sm:divide-x sm:divide-line-soft">
        <div className="border-b border-line-soft py-5 sm:border-b-0 sm:pr-8">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-soft">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-yale font-display text-[11px] font-bold text-white">Y</span>
            Yale University
          </p>
          <p className="mt-2.5 text-sm font-medium text-ink">
            Class of {profile.grad_year}
          </p>
          <p className="text-xs text-ink-soft">Home: {profile.home_city}</p>
        </div>
        <div className="border-b border-line-soft py-5 sm:border-b-0 sm:px-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-soft">
            Work
          </p>
          <p className="mt-2.5 text-sm font-medium text-ink">
            {[profile.role_title, profile.company]
              .filter(Boolean)
              .join(" at ") ||
              profile.industry ||
              "—"}
          </p>
          {profile.industry && profile.role_title && (
            <p className="text-xs text-ink-soft">{profile.industry}</p>
          )}
        </div>
        <div className="py-5 sm:pl-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-soft">
            Interests
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {profile.interests.length === 0 ? (
              <p className="text-sm text-ink-soft">—</p>
            ) : (
              profile.interests.slice(0, 6).map((i) => (
                <span
                  key={i}
                  className="rounded-full bg-paper px-2.5 py-0.5 text-[11px] text-ink"
                >
                  {i}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Home-city photo band */}
      <div className="relative h-36 overflow-hidden rounded-3xl md:h-48">
        <Image
          src={cityPhoto(profile.home_city)}
          alt={profile.home_city}
          fill
          className="object-cover"
          sizes="(max-width: 1024px) 100vw, 55rem"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-yale-night/50 to-transparent" />
        <p className="absolute bottom-3.5 left-5 font-display text-sm italic text-white/90">
          {profile.home_city} — where it all started.
        </p>
      </div>

      {/* Edit area */}
      {editing && (
        <div className="flex flex-col gap-6">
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

      <section>
        <h2 className="mb-3 font-display text-xl font-semibold">
          What connections can see
        </h2>
        <ConsentEditor
          consents={consents}
          keys={CONTACT_SHARING_KEYS}
          allOffHint="Connections won't have a way to reach you outside Passport."
        />
      </section>

      <section>
        <h2 className="mb-3 font-display text-xl font-semibold">
          Privacy &amp; consent
        </h2>
        <ConsentEditor consents={consents} keys={PRIVACY_KEYS} />
      </section>

      <form action={signOut} className="pb-2">
        <Button type="submit" variant="ghost" className="w-full">
          Sign out
        </Button>
      </form>
    </div>
  );
}
