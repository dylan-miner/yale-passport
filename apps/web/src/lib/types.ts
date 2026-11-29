// Row types mirroring supabase/migrations/0001_init.sql.
// Hand-maintained until we generate types with the Supabase CLI.

export const CONSENT_KEYS = [
  "location_detection",
  "directory_visibility",
  "introductions",
  "email_intros",
  "yaa_sharing",
  "share_phone",
  "share_linkedin",
] as const;

export type ConsentKey = (typeof CONSENT_KEYS)[number];

// What a mutual connection can see (enforced in get_match_contact).
export const CONTACT_SHARING_KEYS = [
  "email_intros",
  "share_phone",
  "share_linkedin",
] as const satisfies readonly ConsentKey[];

export const PRIVACY_KEYS = CONSENT_KEYS.filter(
  (k) => !(CONTACT_SHARING_KEYS as readonly ConsentKey[]).includes(k),
);

// A single career-history row (profiles.work_history jsonb).
export interface WorkEntry {
  title: string;
  company: string;
  start_year: number | null;
  end_year: number | null; // null = current role
}

export interface Profile {
  id: string;
  user_id: string | null;
  full_name: string;
  grad_year: number;
  pronouns: string | null;
  personal_email: string | null;
  phone_e164: string | null;
  home_city: string;
  current_city: string;
  industry: string | null;
  company: string | null;
  role_title: string | null;
  work_history: WorkEntry[];
  linkedin_url: string | null;
  portfolio_url: string | null;
  interests: string[];
  networking_goals: string[];
  availability_text: string | null;
  avatar_path: string | null;
  is_synthetic: boolean;
  responsiveness_score: number;
  created_at: string;
  updated_at: string;
}

export interface Consent {
  profile_id: string;
  key: ConsentKey;
  granted: boolean;
  updated_at: string;
}

export interface ConsentEvent {
  id: number;
  profile_id: string;
  key: string;
  granted: boolean;
  source: string;
  created_at: string;
}

export type MatchContext = "proactive" | "requested";
export type MatchStatus =
  | "proposed"
  | "awaiting_counterpart"
  | "mutual"
  | "declined"
  | "expired";
export type MatchResponse = "pending" | "accepted" | "declined";
export type EmailConsent = "pending" | "granted" | "declined";

export interface Match {
  id: string;
  initiator_id: string;
  counterpart_id: string;
  context: MatchContext;
  status: MatchStatus;
  initiator_response: MatchResponse;
  counterpart_response: MatchResponse;
  initiator_email_consent: EmailConsent;
  counterpart_email_consent: EmailConsent;
  match_reason: string | null;
  shared_interests: string[];
  intro_draft: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export type IntroductionStatus =
  | "pending"
  | "simulated"
  | "send_failed"
  | "sent"
  | "replied"
  | "meeting_arranged"
  | "meeting_confirmed";

export interface Introduction {
  id: string;
  match_id: string;
  status: IntroductionStatus;
  provider_email_id: string | null;
  reply_token: string;
  initiator_met_at: string | null;
  counterpart_met_at: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface Notification {
  id: string;
  profile_id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  match_id: string | null;
  read_at: string | null;
  created_at: string;
}

export type ConversationKind = "concierge" | "match";

export interface Conversation {
  id: string;
  kind: ConversationKind;
  match_id: string | null;
  profile_a: string;
  profile_b: string | null;
  created_at: string;
}

export type SenderType = "user" | "alum" | "concierge";
export type Channel = "sms" | "app";
export type Direction = "inbound" | "outbound";

export interface Message {
  id: number;
  conversation_id: string;
  sender_type: SenderType;
  sender_profile_id: string | null;
  channel: Channel;
  direction: Direction;
  body: string;
  meta: Record<string, unknown>;
  twilio_sid: string | null;
  created_at: string;
}

export type CityResourceType = "club" | "group_chat" | "contact" | "link";

export interface CityResource {
  id: string;
  city: string;
  name: string;
  type: CityResourceType;
  url: string | null;
  description: string | null;
  created_at: string;
}

export interface Event {
  id: string;
  city: string;
  title: string;
  description: string | null;
  starts_at: string;
  neighborhood: string | null;
  venue: string | null;
  url: string | null;
  tags: string[];
  source: "seed" | "yaa" | "yalesf" | "yaleboston" | "yalechicago";
  source_ref: string | null;
  ends_at: string | null;
  tz: string | null;
  is_online: boolean;
  categories: string[];
  image_url: string | null;
  synced_at: string | null;
  created_at: string;
}

// Consent-filtered directory view — safe fields only, no contact details.
export interface DirectoryProfile {
  id: string;
  full_name: string;
  grad_year: number;
  current_city: string;
  industry: string | null;
  company: string | null;
  role_title: string | null;
  linkedin_url: string | null;
  interests: string[];
  networking_goals: string[];
  avatar_path: string | null;
}

export type LocationSource = "ip" | "manual" | "sms" | "browser";
export type LocationKind = "travel" | "relocation" | "unknown";

export interface LocationSignal {
  id: number;
  profile_id: string;
  city: string;
  source: LocationSource;
  kind: LocationKind;
  confirmed: boolean;
  starts_on: string | null;
  ends_on: string | null;
  closed_at: string | null;
  created_at: string;
}

export interface EngagementEvent {
  id: number;
  profile_id: string | null;
  type: string;
  meta: Record<string, unknown>;
  created_at: string;
}
