"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar, Wordmark } from "@/components/ui";

const tabs = [
  {
    href: "/discover",
    label: "Discover",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <circle cx="12" cy="12" r="9" />
        <path d="m15 9-1.8 4.2L9 15l1.8-4.2L15 9Z" />
      </svg>
    ),
  },
  {
    href: "/concierge",
    label: "Concierge",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path d="M21 12a8 8 0 0 1-8 8H4l2-3.2A8 8 0 1 1 21 12Z" />
        <circle cx="9" cy="12" r="0.8" fill="currentColor" />
        <circle cx="12.5" cy="12" r="0.8" fill="currentColor" />
        <circle cx="16" cy="12" r="0.8" fill="currentColor" />
      </svg>
    ),
  },
  {
    href: "/connect",
    label: "Connect",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <circle cx="8" cy="8" r="3.2" />
        <circle cx="16.5" cy="9.5" r="2.6" />
        <path d="M3.5 19c.6-3 2.4-4.6 4.5-4.6s3.9 1.6 4.5 4.6M14 15.4c2.6.1 4.4 1.6 5 4" />
      </svg>
    ),
  },
  {
    href: "/profile",
    label: "Profile",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <circle cx="12" cy="8" r="3.6" />
        <path d="M4.5 20c.9-3.9 3.9-6 7.5-6s6.6 2.1 7.5 6" />
      </svg>
    ),
  },
];

const cx = (...parts: Array<string | false>) => parts.filter(Boolean).join(" ");

function BellLink({ active, unread }: { active: boolean; unread: number }) {
  return (
    <Link
      href="/notifications"
      aria-label="Notifications"
      className={cx(
        "relative rounded-full p-2 transition-colors",
        active
          ? "bg-yale/10 text-yale"
          : "text-ink-soft hover:bg-yale/5 hover:text-yale",
      )}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
        <path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6" />
        <path d="M10 19a2.2 2.2 0 0 0 4 0" />
      </svg>
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-yale px-1 text-[10px] font-bold text-white">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}

export type NavUser = { name: string; avatarUrl: string | null };

export function AppNav({
  unreadCount = 0,
  user,
}: {
  unreadCount?: number;
  user?: NavUser;
}) {
  const pathname = usePathname();
  const isActive = (href: string) => pathname.startsWith(href);

  return (
    <>
      {/* desktop top bar */}
      <header className="sticky top-0 z-20 hidden border-b border-line-soft bg-paper/85 backdrop-blur-md md:block">
        <div className="relative mx-auto flex h-[4.5rem] max-w-6xl items-center justify-between px-8">
          <Link href="/discover" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yale/40 rounded-lg">
            <Wordmark size="lg" />
          </Link>
          {/* Tabs are centered in the bar, independent of logo/controls */}
          <nav className="absolute left-1/2 flex h-full -translate-x-1/2 items-center gap-9">
            {tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className={cx(
                  "relative flex h-full items-center text-[15px] transition-colors",
                  "focus-visible:outline-none",
                  isActive(t.href)
                    ? "font-semibold text-yale"
                    : "text-ink-soft hover:text-yale",
                )}
              >
                {t.label}
                {t.href === "/connect" && unreadCount > 0 && (
                  <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-gold" />
                )}
                {isActive(t.href) && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-yale" />
                )}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            <BellLink
              active={isActive("/notifications")}
              unread={unreadCount}
            />
            {user && (
              <Link
                href="/profile"
                aria-label="Your profile"
                className="flex items-center gap-1.5 rounded-full py-1 pl-1 pr-1.5 transition hover:bg-yale/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yale/40"
              >
                <Avatar name={user.name} src={user.avatarUrl} size="sm" />
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5 text-ink-soft">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* mobile top bar — brand only; navigation lives in the tab bar */}
      <header className="sticky top-0 z-20 border-b border-line-soft bg-paper/85 backdrop-blur-md md:hidden">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link href="/discover" aria-label="Passport home">
            <Wordmark />
          </Link>
          <div className="flex items-center">
            <BellLink active={isActive("/notifications")} unread={unreadCount} />
            {user && (
              <Link href="/profile" aria-label="Your profile">
                <Avatar name={user.name} src={user.avatarUrl} size="sm" />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* mobile bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line-soft bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4">
          {tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className={cx(
                "relative flex flex-col items-center gap-0.5 pb-2 pt-2.5 text-[11px] font-medium",
                isActive(t.href) ? "text-yale" : "text-ink-soft",
              )}
            >
              {isActive(t.href) && (
                <span className="absolute top-0 h-0.5 w-8 rounded-full bg-yale" />
              )}
              {t.icon}
              {t.label}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}
