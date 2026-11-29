"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/ui";

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  className: "h-6 w-6",
  "aria-hidden": true,
} as const;

// Icons are used by the phone bottom bar; desktop tabs show text labels.
const tabs: Array<{ href: string; label: string; icon: ReactNode }> = [
  {
    href: "/discover",
    label: "Discover",
    icon: (
      <svg {...iconProps}>
        <circle cx="12" cy="12" r="9" />
        <path d="m15 9-1.8 4.2L9 15l1.8-4.2L15 9Z" />
      </svg>
    ),
  },
  {
    href: "/concierge",
    label: "Concierge",
    icon: (
      <svg {...iconProps}>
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
      <svg {...iconProps}>
        <circle cx="8" cy="8" r="3.2" />
        <circle cx="16.5" cy="9.5" r="2.6" />
        <path d="M3.5 19c.6-3 2.4-4.6 4.5-4.6s3.9 1.6 4.5 4.6M14 15.4c2.6.1 4.4 1.6 5 4" />
      </svg>
    ),
  },
  {
    // Desktop reaches Profile via the top-right avatar; on phones this tab
    // renders the user's photo (this icon is only the no-user fallback).
    href: "/profile",
    label: "Profile",
    icon: (
      <svg {...iconProps}>
        <circle cx="12" cy="8" r="3.6" />
        <path d="M4.5 20c.9-3.9 3.9-6 7.5-6s6.6 2.1 7.5 6" />
      </svg>
    ),
  },
];

const ACTIVE_RING = "ring-2 ring-gold ring-offset-2 ring-offset-[#faf7f0]";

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

function Mark() {
  return (
    <span className="flex items-center gap-3">
      <span className="grid size-10 place-items-center rounded-lg bg-[#00356b] font-display text-xl text-white">
        Y
      </span>
      <span className="font-display text-[1.7rem] text-[#08294b]">
        Yale Passport
      </span>
    </span>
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
      <header className="sticky top-0 z-40 border-b border-[#153b5f]/10 bg-[#faf7f0]/95 backdrop-blur">
        <div className="mx-auto flex h-[74px] max-w-[1440px] items-center justify-between px-5 lg:px-10">
          <Link href="/discover" aria-label="Passport home">
            <Mark />
          </Link>
          {/* ml + mr-auto: tabs sit right after the wordmark, not centered */}
          <nav className="hidden items-stretch self-stretch md:ml-10 md:mr-auto md:flex lg:ml-14">
            {tabs.filter((t) => t.href !== "/profile").map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className={cx("nav-tab", isActive(t.href) && "active")}
              >
                <span className="flex h-full items-center gap-1.5">
                  {t.label}
                  {t.href === "/connect" && unreadCount > 0 && (
                    <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                  )}
                </span>
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <BellLink
              active={isActive("/notifications")}
              unread={unreadCount}
            />
            {user && (
              <Link
                href="/profile"
                aria-label="Your profile"
                aria-current={isActive("/profile") ? "page" : undefined}
                className={cx(
                  "ml-1 hidden rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yale/40 md:block",
                  isActive("/profile") && ACTIVE_RING,
                )}
              >
                <Avatar name={user.name} src={user.avatarUrl} size="md" />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* mobile bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-4 rounded-none border border-white/50 bg-[#faf7f0]/95 p-1.5 text-[#08294b] shadow-2xl backdrop-blur md:hidden">
        {tabs.map((t) => {
          const active = isActive(t.href);
          const isProfile = t.href === "/profile";
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-label={isProfile ? "Your profile" : t.label}
              aria-current={active ? "page" : undefined}
              className={cx(
                "relative flex h-12 items-center justify-center rounded-xl",
                active && !isProfile
                  ? "bg-[#eae2d5] text-[#08294b]"
                  : "text-[#445365]",
              )}
            >
              {isProfile && user ? (
                <span className={cx("rounded-full", active && ACTIVE_RING)}>
                  <Avatar name={user.name} src={user.avatarUrl} size="sm" />
                </span>
              ) : (
                t.icon
              )}
              {t.href === "/connect" && unreadCount > 0 && (
                <span className="absolute right-[30%] top-2 h-1.5 w-1.5 rounded-full bg-gold" />
              )}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
