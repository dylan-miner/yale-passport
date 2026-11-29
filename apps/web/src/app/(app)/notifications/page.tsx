import Link from "next/link";
import { getSessionProfile } from "@/lib/auth";
import { listNotifications } from "@/lib/notifications";
import { Empty } from "@/components/ui";
import { MarkAllRead } from "./mark-all-read";

export const metadata = { title: "Notifications · Passport" };

const ICONS: Record<string, string> = {
  intro_request: "✉",
  match_mutual: "◆",
  intro_email_sent: "→",
  intro_send_failed: "!",
  intro_reply: "↩",
  meeting_arranged: "◷",
  meeting_confirmed: "✓",
};

export default async function NotificationsPage() {
  const profile = await getSessionProfile();
  if (!profile) return null;
  const notifications = await listNotifications(profile.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
            Inbox
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold">
            Notifications
          </h1>
        </div>
        {notifications.some((n) => !n.read_at) && <MarkAllRead />}
      </div>

      {notifications.length === 0 ? (
        <Empty
          title="All caught up."
          body="Intro requests, match updates, and meeting news will land here."
        />
      ) : (
        <ul className="flex flex-col divide-y divide-line-soft rounded-3xl border border-line bg-white">
          {notifications.map((n) => (
            <li key={n.id}>
              <Link
                href={n.link}
                className="flex items-start gap-3 px-5 py-4 transition hover:bg-paper/60"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-yale/10 text-sm text-yale">
                  {ICONS[n.type] ?? "•"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-ink">
                      {n.title}
                    </span>
                    {!n.read_at && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-yale" />
                    )}
                  </span>
                  {n.body && (
                    <span className="mt-0.5 block text-sm text-ink-soft">
                      {n.body}
                    </span>
                  )}
                  <span className="mt-1 block text-[11px] text-ink-soft">
                    {new Date(n.created_at).toLocaleString("en-US", {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
