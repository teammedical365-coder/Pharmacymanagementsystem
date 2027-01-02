import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { HttpError } from "../middleware/error.middleware.js";

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;
const ISO_WEEK_KEY_RE = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;

export interface IsoWeekWindow {
  weekKey: string;
  fromDate: string;
  toDate: string;
  startUtc: Date;
  endUtc: Date;
}

function getEncryptionKeyBuffer(): Buffer {
  const raw = process.env.WEBSITE_SYNC_ENCRYPTION_KEY?.trim() ?? "";
  if (!raw) {
    throw new HttpError(
      500,
      "WEBSITE_SYNC_ENCRYPTION_KEY is not configured on the server. Set a 32-byte key in backend environment variables before saving or rotating website sync secrets."
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  const base64Clean = raw.startsWith("base64:") ? raw.slice(7) : raw;
  const decodedB64 = Buffer.from(base64Clean, "base64");
  if (/^[A-Za-z0-9+/=]+$/.test(base64Clean) && decodedB64.length === 32) {
    return decodedB64;
  }

  if (Buffer.byteLength(raw, "utf8") < 16) {
    throw new HttpError(
      500,
      "WEBSITE_SYNC_ENCRYPTION_KEY must be at least 16 characters (recommended: 32-byte base64 or 64-char hex)."
    );
  }

  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function assertEncryptionKeyConfigured(): void {
  getEncryptionKeyBuffer();
}

export function generateSyncSecret(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function encryptSyncSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    throw new HttpError(400, "Cannot encrypt an empty secret.");
  }
  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(trimmed, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSyncSecret(encryptedPayload: string): string {
  const trimmed = encryptedPayload.trim();
  if (!trimmed) {
    throw new HttpError(400, "Website sync secret has not been generated yet.");
  }
  const parts = trimmed.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new HttpError(500, "Stored website sync secret format is invalid.");
  }

  const key = getEncryptionKeyBuffer();
  const iv = Buffer.from(parts[1], "hex");
  const tag = Buffer.from(parts[2], "hex");
  const cipherText = Buffer.from(parts[3], "hex");

  if (iv.length !== 12 || tag.length !== 16 || cipherText.length === 0) {
    throw new HttpError(500, "Stored website sync secret payload is corrupted.");
  }

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(cipherText),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new HttpError(
      500,
      "Unable to decrypt stored website sync secret. Verify WEBSITE_SYNC_ENCRYPTION_KEY matches the key used to encrypt it."
    );
  }
}

export function signSyncPayload(
  secret: string,
  timestampSeconds: string,
  rawBody: string
): string {
  const hex = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`, "utf8")
    .digest("hex");
  return `sha256=${hex}`;
}

function ipv4ToInt(ip: string): number | null {
  const octets = ip.split(".");
  if (octets.length !== 4) return null;
  let num = 0;
  for (const part of octets) {
    if (!/^\d+$/.test(part)) return null;
    const val = Number(part);
    if (val < 0 || val > 255) return null;
    num = (num << 8) | val;
  }
  return num >>> 0;
}

function isDisallowedIpv4(ip: string): boolean {
  const num = ipv4ToInt(ip);
  if (num === null) return true;

  const first = (num >>> 24) & 0xff;
  const second = (num >>> 16) & 0xff;

  if (first === 0) return true;
  if (first === 10) return true;
  if (first === 100 && second >= 64 && second <= 127) return true;
  if (first === 127) return true;
  if (first === 169 && second === 254) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 0 && ((num >>> 8) & 0xff) === 0) return true;
  if (first === 192 && second === 168) return true;
  if (first === 198 && (second === 18 || second === 19)) return true;
  if (first >= 224) return true;

  return false;
}

export function isDisallowedIp(rawIp: string): boolean {
  const ip = rawIp.split("%")[0]?.trim().toLowerCase() ?? "";
  const version = net.isIP(ip);
  if (version === 4) {
    return isDisallowedIpv4(ip);
  }
  if (version !== 6) {
    return true;
  }

  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return isDisallowedIpv4(mapped);
    }
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0] || "", 16);
      const lo = Number.parseInt(hexParts[1] || "", 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isDisallowedIpv4(ipv4);
      }
    }
    return true;
  }

  if (ip === "::" || ip === "::1") return true;
  if (
    ip.startsWith("fe80:") ||
    ip.startsWith("fe9") ||
    ip.startsWith("fea") ||
    ip.startsWith("feb")
  ) {
    return true;
  }
  if (ip.startsWith("fc") || ip.startsWith("fd")) return true;
  if (ip.startsWith("ff")) return true;

  return false;
}

function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.+$/, "");
  return (
    !lower ||
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata" ||
    lower === "metadata.google.internal" ||
    lower === "instance-data"
  );
}

export async function assertSafeEndpointUrl(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new HttpError(400, "Receiver endpoint URL is required.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpError(400, "Receiver endpoint URL is not a valid URL.");
  }

  if (parsed.username || parsed.password) {
    throw new HttpError(
      400,
      "Receiver endpoint URL must not contain embedded credentials."
    );
  }

  const isProd = process.env.NODE_ENV === "production";
  const cleanHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isLocalhostDev = !isProd && cleanHost === "localhost";

  if (parsed.protocol !== "https:") {
    if (!(isLocalhostDev && parsed.protocol === "http:")) {
      throw new HttpError(
        400,
        isProd
          ? "Receiver endpoint URL must use https://."
          : "Receiver endpoint URL must use https:// (or http://localhost in non-production)."
      );
    }
  }

  if (isLocalhostDev) {
    return parsed.toString();
  }

  if (isDisallowedHostname(cleanHost)) {
    throw new HttpError(
      400,
      "Receiver endpoint hostname points to an internal or reserved network host."
    );
  }

  if (net.isIP(cleanHost)) {
    if (isDisallowedIp(cleanHost)) {
      throw new HttpError(
        400,
        "Receiver endpoint IP address cannot target loopback, private, link-local, or metadata ranges."
      );
    }
    return parsed.toString();
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(cleanHost, { all: true, verbatim: true });
  } catch {
    throw new HttpError(
      400,
      "Could not resolve DNS for receiver endpoint hostname."
    );
  }

  if (!records || records.length === 0) {
    throw new HttpError(
      400,
      "Receiver endpoint hostname returned no DNS records."
    );
  }

  for (const record of records) {
    if (isDisallowedIp(record.address)) {
      throw new HttpError(
        400,
        "Receiver endpoint resolves to a restricted private, loopback, or metadata IP address."
      );
    }
  }

  return parsed.toString();
}

export function assertSafePublicPageUrl(
  rawUrl: string | undefined | null
): string {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) return "";

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpError(400, "Public website URL is not a valid URL.");
  }

  const isProd = process.env.NODE_ENV === "production";
  const cleanHost = parsed.hostname.toLowerCase();
  const isHttpAllowed =
    parsed.protocol === "https:" ||
    (!isProd && parsed.protocol === "http:" && cleanHost === "localhost");
  if (!isHttpAllowed) {
    throw new HttpError(400, "Public website URL must start with https://.");
  }

  return parsed.toString();
}

function formatUtcCalendar(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getIsoWeek1MondayUtcMs(isoYear: number): number {
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4IsoDay = (jan4.getUTCDay() + 6) % 7;
  return jan4.getTime() - jan4IsoDay * DAY_MS;
}

export function getIsoWeekKeyForCalendarDate(
  year: number,
  month: number,
  day: number
): string {
  const midnightMs = Date.UTC(year, month - 1, day);
  const isoDay = (new Date(midnightMs).getUTCDay() + 6) % 7;
  const thursdayMs = midnightMs + (3 - isoDay) * DAY_MS;
  const isoYear = new Date(thursdayMs).getUTCFullYear();
  const mondayMs = midnightMs - isoDay * DAY_MS;
  const week1MondayMs = getIsoWeek1MondayUtcMs(isoYear);
  const weekNum = Math.round((mondayMs - week1MondayMs) / (7 * DAY_MS)) + 1;
  return `${isoYear}-W${String(weekNum).padStart(2, "0")}`;
}

export function getIsoWeekKeyFromUtcDate(now = new Date()): string {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return getIsoWeekKeyForCalendarDate(
    ist.getUTCFullYear(),
    ist.getUTCMonth() + 1,
    ist.getUTCDate()
  );
}

export function parseIsoWeekKey(rawWeekKey?: unknown): IsoWeekWindow {
  const candidate =
    typeof rawWeekKey === "string" && rawWeekKey.trim()
      ? rawWeekKey.trim().toUpperCase()
      : getIsoWeekKeyFromUtcDate();

  const match = candidate.match(ISO_WEEK_KEY_RE);
  if (!match) {
    throw new HttpError(
      400,
      "Invalid weekKey format. Expected ISO week format YYYY-Www (e.g. 2026-W52)."
    );
  }

  const isoYear = Number(match[1]);
  const weekNum = Number(match[2]);
  const week1MondayMs = getIsoWeek1MondayUtcMs(isoYear);
  const nextYearWeek1MondayMs = getIsoWeek1MondayUtcMs(isoYear + 1);
  const targetMondayMs = week1MondayMs + (weekNum - 1) * 7 * DAY_MS;

  if (targetMondayMs >= nextYearWeek1MondayMs) {
    throw new HttpError(
      400,
      `ISO year ${isoYear} does not contain week ${weekNum}.`
    );
  }

  const targetSundayMs = targetMondayMs + 6 * DAY_MS;

  return {
    weekKey: `${isoYear}-W${String(weekNum).padStart(2, "0")}`,
    fromDate: formatUtcCalendar(targetMondayMs),
    toDate: formatUtcCalendar(targetSundayMs),
    startUtc: new Date(targetMondayMs - IST_OFFSET_MS),
    endUtc: new Date(targetSundayMs + DAY_MS - 1 - IST_OFFSET_MS),
  };
}

export function escapeWhiteLabelCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  str = str.replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");

  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const OUTLET_CODE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function assertValidOutletCode(rawCode: string): string {
  const clean = (rawCode ?? "").trim();
  if (!OUTLET_CODE_RE.test(clean)) {
    throw new HttpError(
      400,
      `Invalid outlet code "${clean}". Must match /^[a-z0-9][a-z0-9-]{0,63}$/.`
    );
  }
  return clean;
}

export function resolveOutletCodeBase(branch: {
  code?: string | null;
  name?: string | null;
}): string {
  const raw = (branch.code || branch.name || "outlet").trim().toLowerCase();
  const slug = raw
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56)
    .replace(/-+$/g, "");
  if (!slug || !/^[a-z0-9]/.test(slug)) {
    return "outlet";
  }
  return slug;
}

export function assignTenantOutletCodes<
  T extends { _id: { toString(): string }; code?: string; name?: string },
>(branches: T[]): Array<T & { outletCode: string }> {
  const used = new Set<string>();
  return branches.map((b) => {
    const base = resolveOutletCodeBase(b);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      const prefix = base.slice(0, Math.max(1, 63 - String(suffix).length - 1));
      candidate = `${prefix}-${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    return {
      ...b,
      outletCode: assertValidOutletCode(candidate),
    };
  });
}

export function buildWhiteLabelCsv(
  headers: string[],
  rows: Array<Array<unknown>>
): string {
  const headerLine = headers.map((h) => escapeWhiteLabelCsvCell(h)).join(",");
  const rowLines = rows.map((row) =>
    row.map((cell) => escapeWhiteLabelCsvCell(cell)).join(",")
  );
  return [headerLine, ...rowLines].join("\r\n");
}
