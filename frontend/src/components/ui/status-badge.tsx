import { cn } from "@/lib/utils";

type StatusVariant =
  | "ACTIVE"
  | "SUSPENDED"
  | "LOCKED"
  | "STARTER"
  | "GROWTH"
  | "ENTERPRISE";

const TEXT_STYLES: Record<StatusVariant, string> = {
  ACTIVE: "text-emerald-700",
  SUSPENDED: "text-amber-700",
  LOCKED: "text-rose-700",
  STARTER: "text-slate-600",
  GROWTH: "text-sky-700",
  ENTERPRISE: "text-slate-900",
};

const DOT_STYLES: Record<StatusVariant, string> = {
  ACTIVE: "bg-emerald-500",
  SUSPENDED: "bg-amber-500",
  LOCKED: "bg-rose-500",
  STARTER: "bg-slate-400",
  GROWTH: "bg-sky-500",
  ENTERPRISE: "bg-[var(--brand-primary)]",
};

const PLAN_BADGE_STYLES: Record<string, string> = {
  STARTER: "border-slate-200/80 bg-slate-50 text-slate-600",
  GROWTH: "border-sky-200/70 bg-sky-50/70 text-sky-700",
  ENTERPRISE: "border-slate-200 bg-slate-100/80 text-slate-800",
};

export function StatusBadge({
  value,
  showDot = true,
  className,
}: {
  value: string;
  showDot?: boolean;
  className?: string;
}) {
  const normalized = value.toUpperCase() as StatusVariant;
  const isPlan =
    normalized === "STARTER" ||
    normalized === "GROWTH" ||
    normalized === "ENTERPRISE";

  if (isPlan && !showDot) {
    return (
      <span
        className={cn(
          "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium",
          PLAN_BADGE_STYLES[normalized] ?? "border-slate-200 bg-slate-50 text-slate-700",
          className
        )}
      >
        {value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()}
      </span>
    );
  }

  const textStyle = TEXT_STYLES[normalized] ?? "text-slate-700";
  const dotStyle = DOT_STYLES[normalized] ?? "bg-slate-400";
  const label = value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium",
        textStyle,
        className
      )}
    >
      {showDot && <span className={cn("h-1.5 w-1.5 rounded-full", dotStyle)} />}
      <span>{label}</span>
    </span>
  );
}
