import { type ComponentProps, type ReactNode } from "react";

const cx = (...parts: Array<string | false | undefined>) =>
  parts.filter(Boolean).join(" ");

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "affirm";
  size?: "sm" | "md";
}) {
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none",
        size === "sm" ? "h-9 px-3.5 text-xs" : "h-11 px-5 text-sm",
        variant === "primary" && "bg-yale text-white hover:bg-yale-deep",
        variant === "affirm" && "bg-affirm text-white hover:bg-affirm/90",
        variant === "secondary" &&
          "bg-white text-yale border border-line hover:border-yale/40",
        variant === "ghost" && "text-ink-soft hover:text-ink hover:bg-line/50",
        className,
      )}
      {...props}
    />
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-soft">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-soft">{hint}</span>}
    </label>
  );
}

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cx(
        "w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink",
        "placeholder:text-ink-soft/60 focus:border-yale/50 focus:outline-none focus:ring-2 focus:ring-yale/15",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cx(
        "w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink",
        "focus:border-yale/50 focus:outline-none focus:ring-2 focus:ring-yale/15",
        className,
      )}
      {...props}
    />
  );
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cx(
        "rounded-2xl border border-line bg-card shadow-[0_1px_2px_rgba(21,34,56,0.05)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative h-7 w-12 shrink-0 rounded-full transition-colors",
        checked ? "bg-affirm" : "bg-line",
        disabled && "opacity-50",
      )}
    >
      <span
        className={cx(
          "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all",
          checked ? "left-[22px]" : "left-0.5",
        )}
      />
    </button>
  );
}

export function Wordmark({
  dark = false,
  size = "md",
}: {
  dark?: boolean;
  size?: "md" | "lg";
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={cx(
          "flex items-center justify-center rounded-lg font-display font-semibold",
          size === "lg" ? "h-10 w-10 text-xl" : "h-9 w-9 text-lg",
          dark ? "bg-white text-yale" : "bg-yale text-white",
        )}
      >
        Y
      </span>
      <span
        className={cx(
          "font-display tracking-tight",
          size === "lg" ? "text-2xl" : "text-xl",
          dark ? "text-white" : "text-yale",
        )}
      >
        Yale <span className="font-semibold">Passport</span>
      </span>
    </div>
  );
}

// ── Primitives added for the visual overhaul ─────────────────────────────

export function initials(name: string) {
  return name
    .split(" ")
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function Avatar({
  name,
  src,
  size = "md",
  className,
}: {
  name: string;
  // Point at /api/avatar/<profile_id> — signs + redirects server-side.
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const dims = cx(
    size === "sm" && "h-8 w-8 text-xs",
    size === "md" && "h-10 w-10 text-sm",
    size === "lg" && "h-14 w-14 text-lg",
    size === "xl" && "h-16 w-16 text-xl",
  );
  if (src) {
    return (
      // Signed avatar route — plain img (blob/redirect, not optimizable).
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name}
        className={cx("shrink-0 rounded-full object-cover", dims, className)}
      />
    );
  }
  return (
    <div
      className={cx(
        "flex shrink-0 items-center justify-center rounded-full bg-yale/10 font-display font-semibold text-yale",
        dims,
        className,
      )}
    >
      {initials(name)}
    </div>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">
      {children}
    </p>
  );
}

// Editorial section header — serif title + hairline, optional trailing link.
export function SectionHead({
  title,
  link,
}: {
  title: ReactNode;
  link?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line-soft pb-3">
      <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
        {title}
      </h2>
      {link && <div className="shrink-0 text-sm font-medium text-yale">{link}</div>}
    </div>
  );
}

// Small status/label pill (YAA, Club, Requested, Connected…)
export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "yale" | "gold" | "affirm" | "warn";
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        tone === "neutral" && "bg-ink/5 text-ink-soft",
        tone === "yale" && "bg-yale/10 text-yale",
        tone === "gold" && "bg-gold-soft text-gold",
        tone === "affirm" && "bg-affirm-soft text-affirm",
        tone === "warn" && "bg-amber-100 text-amber-800",
      )}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1 className="mt-1 font-display text-3xl font-semibold">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
    </div>
  );
}

export function Notice({
  tone = "info",
  children,
  onDismiss,
}: {
  tone?: "info" | "success" | "error";
  children: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div
      className={cx(
        "flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm",
        tone === "info" && "border border-yale/20 bg-yale/5 text-ink",
        tone === "success" && "border border-affirm/30 bg-affirm-soft text-affirm",
        tone === "error" && "border border-red-200 bg-red-50 text-red-800",
      )}
    >
      <span>{children}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 font-medium underline underline-offset-2"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function Empty({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white/50 px-5 py-7 text-center">
      <p className="font-display text-lg italic text-ink">{title}</p>
      {body && <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-soft">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
