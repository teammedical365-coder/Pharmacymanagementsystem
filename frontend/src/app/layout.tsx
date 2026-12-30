import type { CSSProperties, ReactNode } from "react";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { getRequestTenantContext } from "@/lib/tenant-context";
import { ThemeProvider } from "@/components/providers/theme-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const { branding } = await getRequestTenantContext();
  return {
    title: `${branding.displayName} — Clinical Pharmacy ERP`,
    description:
      "Multi-tenant white-label pharmacy management, GST billing, and branch compliance platform.",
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
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#FAFAFA] text-[#0F172A] flex flex-col">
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
