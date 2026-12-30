import { cn } from "@/lib/utils";

type StatusVariant =
  | "ACTIVE"
  | "SUSPENDED"
  | "LOCKED"
  | "STARTER"
  | "GROWTH"
  | "ENTERPRISE";

const BADGE_STYLES: Record<StatusVariant, string> = {
  ACTIVE: "border-emerald-200 bg-emerald-50 text-emerald-700",
  SUSPENDED: "border-amber-200 bg-amber-50 text-amber-800",
  LOCKED: "border-rose-200 bg-rose-50 text-rose-700",
  STARTER: "border-slate-200 bg-slate-50 text-slate-700",
  GROWTH: "border-sky-200 bg-sky-50 text-sky-700",
  ENTERPRISE: "border-indigo-200 bg-indigo-50 text-indigo-700",
};

const DOT_STYLES: Record<StatusVariant, string> = {
  ACTIVE: "bg-emerald-500",
  SUSPENDED: "bg-amber-500",
  LOCKED: "bg-rose-500",
  STARTER: "bg-slate-400",
  GROWTH: "bg-sky-500",
  ENTERPRISE: "bg-indigo-500",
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
  const badgeStyle =
    BADGE_STYLES[normalized] ?? "border-slate-200 bg-slate-50 text-slate-700";
  const dotStyle = DOT_STYLES[normalized] ?? "bg-slate-400";
  const label = value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-tight",
        badgeStyle,
        className
      )}
    >
      {showDot && <span className={cn("h-1.5 w-1.5 rounded-full", dotStyle)} />}
      <span>{label}</span>
    </span>
  );
}
