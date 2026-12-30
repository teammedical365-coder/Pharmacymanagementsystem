"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

export interface ThemeBrandingValue {
  displayName: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  invoiceFooter: string;
  supportPhone: string;
  whiteLabelActive: boolean;
  tenantName: string | null;
  subdomain: string | null;
  host: string;
}

const PLATFORM_FALLBACK =
  process.env.NEXT_PUBLIC_PLATFORM_NAME?.trim() || "Medical 365";

const DEFAULT_LOGO = "/medical365-logo.png";
const DEFAULT_FAVICON = "/medical365fav.jpg";

const DEFAULT_THEME_VALUE: ThemeBrandingValue = {
  displayName: PLATFORM_FALLBACK,
  logoUrl: DEFAULT_LOGO,
  primaryColor: "#0d9488",
  accentColor: "#0284c7",
  invoiceFooter: "",
  supportPhone: "",
  whiteLabelActive: false,
  tenantName: null,
  subdomain: null,
  host: "localhost",
};

const ThemeBrandingContext = createContext<ThemeBrandingValue>(DEFAULT_THEME_VALUE);

function hexToRgbTuple(hex: string): string | null {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `${r}, ${g}, ${b}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `${r}, ${g}, ${b}`;
  }
  return null;
}

export function ThemeProvider({
  value,
  children,
}: {
  value: ThemeBrandingValue;
  children: ReactNode;
}) {
  useEffect(() => {
    const root = document.documentElement;
    const primary = value.primaryColor || DEFAULT_THEME_VALUE.primaryColor;
    const accent = value.accentColor || DEFAULT_THEME_VALUE.accentColor;

    root.style.setProperty("--brand-primary", primary);
    root.style.setProperty("--brand-accent", accent);
    root.style.setProperty("--primary-color", primary);
    root.style.setProperty("--secondary-color", accent);

    if (value.whiteLabelActive) {
      root.style.setProperty("--brand-600", primary);
      root.style.setProperty("--brand-500", primary);
      const rgb = hexToRgbTuple(primary);
      if (rgb) {
        root.style.setProperty("--brand-50", `rgba(${rgb}, 0.08)`);
        root.style.setProperty("--brand-100", `rgba(${rgb}, 0.14)`);
        root.style.setProperty("--shadow-brand", `0 8px 24px rgba(${rgb}, 0.25)`);
      }
      root.style.setProperty(
        "--gradient-brand",
        `linear-gradient(135deg, ${primary} 0%, ${accent} 100%)`
      );
    }

    const brandTitle = value.displayName || PLATFORM_FALLBACK;
    if (typeof document !== "undefined") {
      document.title = `${brandTitle} — Clinical Pharmacy Suite`;

      const customFavicon =
        value.whiteLabelActive &&
        value.logoUrl &&
        value.logoUrl !== DEFAULT_LOGO
          ? value.logoUrl
          : DEFAULT_FAVICON;

      let iconLink = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
      if (!iconLink) {
        iconLink = document.createElement("link");
        iconLink.rel = "icon";
        document.head.appendChild(iconLink);
      }
      iconLink.href = customFavicon;
    }
  }, [value]);

  return (
    <ThemeBrandingContext.Provider value={value}>
      {children}
    </ThemeBrandingContext.Provider>
  );
}

export function useThemeBranding(): ThemeBrandingValue {
  return useContext(ThemeBrandingContext);
}
