"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/ui";

const tabs = [
  { href: "/discover", label: "Discover" },
  { href: "/concierge", label: "Concierge" },
  { href: "/connect", label: "Connect" },
  { href: "/profile", label: "Profile" },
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
          <nav className="hidden items-stretch self-stretch md:flex">
            {tabs.map((t) => (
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
                className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yale/40"
              >
                <Avatar name={user.name} src={user.avatarUrl} size="md" />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* mobile bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-4 rounded-none border border-white/50 bg-[#faf7f0]/95 p-1.5 text-[#08294b] shadow-2xl backdrop-blur md:hidden">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={cx(
              "relative rounded-xl px-2 py-3 text-center text-[11px] font-semibold",
              isActive(t.href)
                ? "bg-[#eae2d5] text-[#08294b]"
                : "text-[#445365]",
            )}
          >
            {t.label}
            {t.href === "/connect" && unreadCount > 0 && (
              <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-gold" />
            )}
          </Link>
        ))}
      </nav>
    </>
  );
}
