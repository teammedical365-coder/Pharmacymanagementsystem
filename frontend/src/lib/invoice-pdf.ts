export async function openSignedPurchaseInvoicePdf(
  invoiceId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanId = String(invoiceId || "").trim();
  if (!cleanId) {
    return { ok: false, error: "Invalid invoice ID for PDF preview." };
  }

  const popup = window.open("about:blank", "_blank");
  if (popup) {
    popup.opener = null;
  }

  try {
    const response = await fetch(
      `/api/v1/pharmacy/purchase-invoices/${encodeURIComponent(cleanId)}/pdf`,
      {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      }
    );

    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      signedUrl?: string;
      url?: string;
      message?: string;
      error?: string;
    } | null;

    const targetUrl = payload?.signedUrl || payload?.url;
    if (!response.ok || !payload?.ok || !targetUrl) {
      if (popup) popup.close();
      const fallbackMsg =
        response.status === 403
          ? "Access denied (403): You do not have permission to view this invoice PDF."
          : response.status === 503
            ? "ImageKit cloud storage is not configured on the backend to sign this PDF."
            : "Unable to retrieve signed invoice PDF link.";
      return {
        ok: false,
        error: payload?.message || payload?.error || fallbackMsg,
      };
    }

    if (popup) {
      popup.location.assign(targetUrl);
      return { ok: true };
    }

    const opened = window.open(targetUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      return {
        ok: false,
        error:
          "Pop-up blocked by browser. Allow pop-ups for this site to open the invoice PDF.",
      };
    }
    return { ok: true };
  } catch {
    if (popup) popup.close();
    return {
      ok: false,
      error: "Network error while requesting signed invoice PDF URL.",
    };
  }
}
