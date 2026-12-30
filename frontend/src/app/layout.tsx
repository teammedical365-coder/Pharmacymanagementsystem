import type { CSSProperties, ReactNode } from "react";
import type { Metadata } from "next";
import { JetBrains_Mono, Outfit, Plus_Jakarta_Sans } from "next/font/google";
import {
  DEFAULT_FAVICON_PATH,
  DEFAULT_ICON_PATH,
  DEFAULT_LOGO_PATH,
  getRequestTenantContext,
} from "@/lib/tenant-context";
import { ThemeProvider } from "@/components/providers/theme-provider";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-primary-sans",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
});

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export async function generateMetadata(): Promise<Metadata> {
  const { branding, whiteLabelActive } = await getRequestTenantContext();
  const displayName = branding.displayName || "Medical 365";
  const hasCustomLogo =
    whiteLabelActive &&
    Boolean(branding.logoUrl) &&
    branding.logoUrl !== DEFAULT_LOGO_PATH;
  const iconHref = hasCustomLogo ? branding.logoUrl : DEFAULT_FAVICON_PATH;
  const appleHref = hasCustomLogo ? branding.logoUrl : DEFAULT_ICON_PATH;

  return {
    title: `${displayName} — Clinical Pharmacy Suite`,
    description:
      "Medical 365 multi-tenant white-label pharmacy management, GST billing, inventory intelligence, and branch compliance platform.",
    icons: {
      icon: [{ url: iconHref }],
      shortcut: [{ url: iconHref }],
      apple: [{ url: appleHref }],
    },
  };
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const tenantContext = await getRequestTenantContext();
  const { branding, whiteLabelActive, tenant, host } = tenantContext;

  const rootStyle = {
    "--brand-primary": branding.primaryColor,
    "--brand-accent": branding.accentColor,
  } as CSSProperties;

  return (
    <html
      lang="en"
      style={rootStyle}
      data-brand-name={branding.displayName}
      data-brand-logo={branding.logoUrl}
      data-white-label={whiteLabelActive ? "true" : "false"}
      className={`${plusJakartaSans.variable} ${outfit.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#f8fafc] text-[#1e293b] flex flex-col">
        <ThemeProvider
          value={{
            displayName: branding.displayName,
            logoUrl: branding.logoUrl,
            primaryColor: branding.primaryColor,
            accentColor: branding.accentColor,
            invoiceFooter: branding.invoiceFooter,
            supportPhone: branding.supportPhone,
            whiteLabelActive,
            tenantName: tenant?.name ?? null,
            subdomain: tenant?.subdomain ?? null,
            host,
          }}
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
