import crypto from "node:crypto";
import path from "node:path";

const IMAGEKIT_UPLOAD_URL = "https://upload.imagekit.io/api/v1/files/upload";
const IMAGEKIT_FILES_API_URL = "https://api.imagekit.io/v1/files";
const DEFAULT_IMAGEKIT_FOLDER = "/medical365/purchase-invoices";

export interface ImageKitConfig {
  publicKey: string;
  privateKey: string;
  urlEndpoint: string;
  folder: string;
}

export interface ImageKitUploadResult {
  fileId: string;
  filePath: string;
  url: string;
  name: string;
  size: number;
}

export class ImageKitServiceError extends Error {
  code: string;
  statusCode: number;

  constructor(code: string, message: string, statusCode = 502) {
    super(message);
    this.name = "ImageKitServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

function normalizeFolder(rawFolder: string | undefined): string {
  const cleaned = String(rawFolder || DEFAULT_IMAGEKIT_FOLDER)
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/\/+$/, "");
  if (!cleaned) return DEFAULT_IMAGEKIT_FOLDER;
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

function sanitizeSegment(raw: string, fallback = "default"): string {
  const cleaned = String(raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || fallback;
}

export function sanitizePdfFileName(fileName: string): string {
  const baseName = path.basename(String(fileName || "")).replace(/\.pdf$/i, "");
  const safeBase = baseName
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return `${safeBase || "purchase-invoice"}.pdf`;
}

export function getImageKitConfig(): ImageKitConfig | null {
  const publicKey = String(process.env.IMAGEKIT_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.IMAGEKIT_PRIVATE_KEY || "").trim();
  const urlEndpoint = String(process.env.IMAGEKIT_URL_ENDPOINT || "")
    .trim()
    .replace(/\/+$/, "");
  const folder = normalizeFolder(process.env.IMAGEKIT_FOLDER);

  if (!publicKey || !privateKey || !urlEndpoint) {
    return null;
  }

  return {
    publicKey,
    privateKey,
    urlEndpoint,
    folder,
  };
}

export function isImageKitConfigured(): boolean {
  return getImageKitConfig() !== null;
}

function buildBasicAuthHeader(privateKey: string): string {
  const token = Buffer.from(`${privateKey}:`, "utf8").toString("base64");
  return `Basic ${token}`;
}

export async function uploadPurchaseInvoicePdf(params: {
  buffer: Buffer;
  fileName: string;
  tenantId: string;
  branchId: string;
}): Promise<ImageKitUploadResult> {
  const cfg = getImageKitConfig();
  if (!cfg) {
    throw new ImageKitServiceError(
      "IMAGEKIT_NOT_CONFIGURED",
      "ImageKit cloud storage is not configured on the backend.",
      503
    );
  }

  const { buffer, fileName, tenantId, branchId } = params;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ImageKitServiceError(
      "EMPTY_PDF",
      "Cannot upload an empty PDF buffer.",
      400
    );
  }

  const safeTenant = sanitizeSegment(tenantId, "tenant");
  const safeBranch = sanitizeSegment(branchId, "branch");
  const safeFileName = sanitizePdfFileName(fileName);
  const targetFolder = `${cfg.folder}/${safeTenant}/${safeBranch}`;

  const form = new FormData();
  const pdfBlob = new Blob([new Uint8Array(buffer)], {
    type: "application/pdf",
  });
  form.append("file", pdfBlob, safeFileName);
  form.append("fileName", safeFileName);
  form.append("folder", targetFolder);
  form.append("useUniqueFileName", "true");
  form.append("isPrivateFile", "true");

  let response: globalThis.Response;
  try {
    response = await fetch(IMAGEKIT_UPLOAD_URL, {
      method: "POST",
      headers: {
        Authorization: buildBasicAuthHeader(cfg.privateKey),
      },
      body: form,
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Network error contacting ImageKit";
    throw new ImageKitServiceError(
      "IMAGEKIT_NETWORK_ERROR",
      `ImageKit upload request failed: ${msg}`,
      502
    );
  }

  const payloadText = await response.text();
  let parsed: {
    fileId?: string;
    filePath?: string;
    url?: string;
    name?: string;
    size?: number;
    message?: string;
    help?: string;
  } = {};

  if (payloadText) {
    try {
      parsed = JSON.parse(payloadText) as typeof parsed;
    } catch {
      parsed = {};
    }
  }

  if (!response.ok || !parsed.fileId || !parsed.filePath) {
    const detail =
      parsed.message ||
      parsed.help ||
      `HTTP ${response.status} ${response.statusText || ""}`.trim();
    throw new ImageKitServiceError(
      "IMAGEKIT_UPLOAD_FAILED",
      `ImageKit upload failed (${response.status}): ${detail}`,
      response.status >= 400 && response.status < 600 ? response.status : 502
    );
  }

  return {
    fileId: parsed.fileId,
    filePath: parsed.filePath,
    url: parsed.url || `${cfg.urlEndpoint}/${parsed.filePath.replace(/^\/+/, "")}`,
    name: parsed.name || safeFileName,
    size: typeof parsed.size === "number" ? parsed.size : buffer.length,
  };
}

export function buildSignedPdfUrl(
  filePath: string,
  expiresInSeconds = 300
): string {
  const cfg = getImageKitConfig();
  if (!cfg) {
    throw new ImageKitServiceError(
      "IMAGEKIT_NOT_CONFIGURED",
      "ImageKit cloud storage is not configured on the backend.",
      503
    );
  }

  const rawPath = String(filePath || "").trim();
  if (!rawPath) {
    throw new ImageKitServiceError(
      "MISSING_PDF_PATH",
      "Invoice PDF cloud file path is missing.",
      404
    );
  }

  const normalizedEndpoint = `${cfg.urlEndpoint}/`;
  const relativePath = rawPath.startsWith(normalizedEndpoint)
    ? rawPath.slice(normalizedEndpoint.length)
    : rawPath.replace(/^\/+/, "");

  const safeExpirySeconds = Math.max(30, Math.floor(expiresInSeconds));
  const expiryTimestamp = Math.floor(Date.now() / 1000) + safeExpirySeconds;

  const baseUrl = `${normalizedEndpoint}${relativePath}`;
  const stringToSign = `${relativePath}${expiryTimestamp}`;
  const signature = crypto
    .createHmac("sha1", cfg.privateKey)
    .update(stringToSign)
    .digest("hex");

  const separator = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${separator}ik-t=${expiryTimestamp}&ik-s=${signature}`;
}

export async function deleteImageKitFile(fileId: string): Promise<boolean> {
  const trimmedId = String(fileId || "").trim();
  if (!trimmedId) return false;

  const cfg = getImageKitConfig();
  if (!cfg) return false;

  try {
    const response = await fetch(
      `${IMAGEKIT_FILES_API_URL}/${encodeURIComponent(trimmedId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: buildBasicAuthHeader(cfg.privateKey),
        },
        signal: AbortSignal.timeout(15000),
      }
    );

    if (response.ok || response.status === 404) {
      return true;
    }

    console.warn(
      `[imagekit] Failed to delete file (${response.status}) during cleanup`
    );
    return false;
  } catch {
    console.warn("[imagekit] Cleanup delete request encountered a network error");
    return false;
  }
}
