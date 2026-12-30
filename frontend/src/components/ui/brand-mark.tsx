"use client";

import { useState } from "react";
import Image from "next/image";
import { ShieldPlus } from "lucide-react";
import { cn } from "@/lib/utils";

interface BrandMarkProps {
  displayName: string;
  logoUrl?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES = {
  sm: "h-8 w-8 rounded-md",
  md: "h-9 w-9 rounded-lg",
  lg: "h-11 w-11 rounded-lg",
};

const ICON_SIZES = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
};

export function BrandMark({
  displayName,
  logoUrl,
  size = "md",
  className,
}: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(logoUrl && logoUrl.trim().length > 0 && !imgFailed);

  if (showImage && logoUrl) {
    return (
      <div
        className={cn(
          "relative shrink-0 overflow-hidden border border-slate-200 bg-white",
          SIZE_CLASSES[size],
          className
        )}
      >
        <Image
          src={logoUrl}
          alt={displayName}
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
        "flex shrink-0 items-center justify-center bg-brand-primary text-white",
        SIZE_CLASSES[size],
        className
      )}
      aria-hidden="true"
    >
      <ShieldPlus className={ICON_SIZES[size]} strokeWidth={2} />
    </div>
  );
}
