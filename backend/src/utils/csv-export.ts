import { HttpError } from "../middleware/error.middleware.js";

const IST_OFFSET_MS = 330 * 60 * 1000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface WeeklyDateWindow {
  weekStartStr: string;
  weekEndStr: string;
  label: string;
  startUtc: Date;
  endUtc: Date;
}

function formatUtcCalendarDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseCalendarDateParts(
  dateStr: string,
  fieldLabel: string
): { year: number; month: number; day: number } {
  if (!ISO_DATE_RE.test(dateStr)) {
    throw new HttpError(
      400,
      `Invalid ${fieldLabel}: expected YYYY-MM-DD date format.`
    );
  }
  const [yStr, mStr, dStr] = dateStr.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new HttpError(
      400,
      `Invalid calendar date for ${fieldLabel}: ${dateStr}`
    );
  }
  return { year, month, day };
}

export function getDefaultIstWeekRange(now = new Date()): {
  weekStartStr: string;
  weekEndStr: string;
} {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const utcDay = istNow.getUTCDay();
  const daysSinceMonday = (utcDay + 6) % 7;
  const mondayUtcMs =
    Date.UTC(
      istNow.getUTCFullYear(),
      istNow.getUTCMonth(),
      istNow.getUTCDate()
    ) -
    daysSinceMonday * 86_400_000;
  const sundayUtcMs = mondayUtcMs + 6 * 86_400_000;

  return {
    weekStartStr: formatUtcCalendarDate(new Date(mondayUtcMs)),
    weekEndStr: formatUtcCalendarDate(new Date(sundayUtcMs)),
  };
}

export function parseWeeklyDateRange(
  weekStartRaw?: unknown,
  weekEndRaw?: unknown
): WeeklyDateWindow {
  const sRaw = typeof weekStartRaw === "string" ? weekStartRaw.trim() : "";
  const eRaw = typeof weekEndRaw === "string" ? weekEndRaw.trim() : "";

  let weekStartStr = sRaw;
  let weekEndStr = eRaw;

  if (!weekStartStr && !weekEndStr) {
    const def = getDefaultIstWeekRange();
    weekStartStr = def.weekStartStr;
    weekEndStr = def.weekEndStr;
  } else if (weekStartStr && !weekEndStr) {
    const sp = parseCalendarDateParts(weekStartStr, "weekStart");
    const endMs =
      Date.UTC(sp.year, sp.month - 1, sp.day) + 6 * 86_400_000;
    weekEndStr = formatUtcCalendarDate(new Date(endMs));
  } else if (!weekStartStr && weekEndStr) {
    const ep = parseCalendarDateParts(weekEndStr, "weekEnd");
    const startMs =
      Date.UTC(ep.year, ep.month - 1, ep.day) - 6 * 86_400_000;
    weekStartStr = formatUtcCalendarDate(new Date(startMs));
  }

  const sp = parseCalendarDateParts(weekStartStr, "weekStart");
  const ep = parseCalendarDateParts(weekEndStr, "weekEnd");

  const startDayMs = Date.UTC(sp.year, sp.month - 1, sp.day);
  const endDayMs = Date.UTC(ep.year, ep.month - 1, ep.day);

  if (endDayMs < startDayMs) {
    throw new HttpError(
      400,
      "Invalid reporting week: weekEnd must be on or after weekStart."
    );
  }

  const spanDays = Math.round((endDayMs - startDayMs) / 86_400_000) + 1;
  if (spanDays > 31) {
    throw new HttpError(
      400,
      "Reporting range cannot exceed 31 days per CSV export."
    );
  }

  return {
    weekStartStr,
    weekEndStr,
    label: `${weekStartStr} to ${weekEndStr}`,
    startUtc: new Date(startDayMs - IST_OFFSET_MS),
    endUtc: new Date(endDayMs + 86_400_000 - 1 - IST_OFFSET_MS),
  };
}

export function formatIstDate(value?: Date | string | null): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return formatUtcCalendarDate(new Date(d.getTime() + IST_OFFSET_MS));
}

export function formatIstDateTime(value?: Date | string | null): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const datePart = formatUtcCalendarDate(ist);
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const mm = String(ist.getUTCMinutes()).padStart(2, "0");
  const ss = String(ist.getUTCSeconds()).padStart(2, "0");
  return `${datePart} ${hh}:${mm}:${ss} IST`;
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value).replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");

  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }

  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(
  headers: string[],
  rows: Array<Array<unknown>>
): string {
  const headerLine = headers.map((h) => escapeCsvCell(h)).join(",");
  const rowLines = rows.map((row) =>
    row.map((cell) => escapeCsvCell(cell)).join(",")
  );
  const body = [headerLine, ...rowLines].join("\r\n");
  return `\uFEFF${body}`;
}

export function sanitizeExportSlug(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "pharmacy"
  );
}
