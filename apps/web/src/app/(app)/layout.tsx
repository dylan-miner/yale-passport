import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { AppNav } from "@/components/nav";
import { LocationPrompt } from "@/components/location-prompt";
import { getSessionProfile, requireUser } from "@/lib/auth";
import { getUnreadCount } from "@/lib/notifications";

// Gates routed content on a session; redirects to /login before rendering
// children if there isn't one.
async function AuthGate({ children }: { children: ReactNode }) {
  await requireUser();
  return <>{children}</>;
}

async function NavWithBadge() {
  await connection();
  const profile = await getSessionProfile();
  const unread = profile ? await getUnreadCount(profile.id) : 0;
  return (
    <AppNav
      unreadCount={unread}
      user={
        profile
          ? {
              name: profile.full_name,
              avatarUrl: profile.avatar_path
                ? `/api/avatar/${profile.id}`
                : null,
            }
          : undefined
      }
    />
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <Suspense fallback={<AppNav />}>
        <NavWithBadge />
      </Suspense>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 md:px-8 md:pb-12 md:pt-8">
        <Suspense fallback={null}>
          <AuthGate>
            <LocationPrompt />
            {children}
          </AuthGate>
        </Suspense>
      </main>
    </div>
  );
}
