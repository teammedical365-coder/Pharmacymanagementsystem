"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy, ExternalLink, Globe } from "lucide-react";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { getTenantPortalUrl } from "@/lib/hostname-resolver";

interface TenantPortalPillProps {
  slug: string;
  customDomain?: string | null;
  includeLoginPath?: boolean;
}

const subscribeNoop = () => () => {};

export function TenantPortalPill({
  slug,
  customDomain,
  includeLoginPath = true,
}: TenantPortalPillProps) {
  const [copied, setCopied] = useState(false);
  const { host: requestHost } = useThemeBranding();

  const url = useSyncExternalStore(
    subscribeNoop,
    () => getTenantPortalUrl(slug, customDomain, includeLoginPath, requestHost),
    () => getTenantPortalUrl(slug, customDomain, includeLoginPath, requestHost)
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="inline-flex items-center gap-1.5 flex-wrap">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="h-detail-login-pill-link"
        title={`Open ${url}`}
      >
        <Globe className="h-3 w-3 shrink-0 text-blue-600" />
        <span className="truncate max-w-[260px] font-mono text-[11.5px]">
          {url}
        </span>
        <ExternalLink className="h-3 w-3 shrink-0" />
      </a>
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
        title="Copy Tenant URL"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-emerald-600" />
            <span className="text-emerald-700">Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
}
