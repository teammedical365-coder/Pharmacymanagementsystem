"use client";

import { useState } from "react";
import Image from "next/image";
import { ShieldPlus } from "lucide-react";
import { cn } from "@/lib/utils";

interface BrandMarkProps {
  displayName: string;
  logoUrl?: string;
  size?: "sm" | "md" | "lg";
  variant?: "icon" | "full";
  className?: string;
}

const DEFAULT_FULL_LOGO = "/medical365-logo.png";
const DEFAULT_ICON_LOGO = "/medical365-icon.png";

const ICON_SIZE_CLASSES = {
  sm: "h-9 w-9 rounded-xl",
  md: "h-10 w-10 rounded-xl",
  lg: "h-12 w-12 rounded-2xl",
};

const FULL_SIZE_CLASSES = {
  sm: "h-8 max-w-[155px]",
  md: "h-9 max-w-[180px]",
  lg: "h-11 max-w-[220px]",
};

const FALLBACK_ICON_SIZES = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
};

export function BrandMark({
  displayName,
  logoUrl,
  size = "md",
  variant = "icon",
  className,
}: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const trimmed = (logoUrl ?? "").trim();
  const isDefaultLogo =
    !trimmed || trimmed === DEFAULT_FULL_LOGO || trimmed === DEFAULT_ICON_LOGO;

  const effectiveSrc = isDefaultLogo
    ? variant === "full"
      ? DEFAULT_FULL_LOGO
      : DEFAULT_ICON_LOGO
    : trimmed;

  if (!imgFailed) {
    if (variant === "full") {
      return (
        <div
          className={cn(
            "relative flex shrink-0 items-center",
            FULL_SIZE_CLASSES[size],
            className
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={effectiveSrc}
            alt={displayName || "Medical 365"}
            className="h-full w-auto max-w-full object-contain"
            onError={() => setImgFailed(true)}
          />
        </div>
      );
    }

    return (
      <div
        className={cn(
          "relative shrink-0 overflow-hidden border border-slate-200 bg-white shadow-2xs",
          ICON_SIZE_CLASSES[size],
          className
        )}
      >
        <Image
          src={effectiveSrc}
          alt={displayName || "Medical 365"}
          fill
          unoptimized
          className="object-contain p-1"
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center bg-[var(--brand-primary)] text-white",
        ICON_SIZE_CLASSES[size],
        className
      )}
      aria-hidden="true"
    >
      <ShieldPlus className={FALLBACK_ICON_SIZES[size]} strokeWidth={2} />
    </div>
  );
}
