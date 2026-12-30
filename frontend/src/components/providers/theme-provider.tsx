"use client";

import { createContext, useContext, type ReactNode } from "react";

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
  process.env.NEXT_PUBLIC_PLATFORM_NAME?.trim() || "PharmaOS";

const DEFAULT_THEME_VALUE: ThemeBrandingValue = {
  displayName: PLATFORM_FALLBACK,
  logoUrl: "",
  primaryColor: "#0F766E",
  accentColor: "#0284C7",
  invoiceFooter: "",
  supportPhone: "",
  whiteLabelActive: false,
  tenantName: null,
  subdomain: null,
  host: "localhost",
};

const ThemeBrandingContext = createContext<ThemeBrandingValue>(DEFAULT_THEME_VALUE);

export function ThemeProvider({
  value,
  children,
}: {
  value: ThemeBrandingValue;
  children: ReactNode;
}) {
  return (
    <ThemeBrandingContext.Provider value={value}>
      {children}
    </ThemeBrandingContext.Provider>
  );
}

export function useThemeBranding(): ThemeBrandingValue {
  return useContext(ThemeBrandingContext);
}
