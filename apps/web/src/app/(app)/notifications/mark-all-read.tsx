"use client";

import { useRouter } from "next/navigation";

export function MarkAllRead() {
  const router = useRouter();
  return (
    <button
      onClick={async () => {
        await fetch("/api/notifications/read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ all: true }),
        });
        router.refresh();
      }}
      className="rounded-full border border-line px-4 py-1.5 text-xs font-medium text-ink transition hover:border-ink-soft"
    >
      Mark all read
    </button>
  );
}
