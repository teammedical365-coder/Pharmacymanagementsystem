import { HttpError } from "../middleware/error.middleware.js";
import type {
  WebsiteSyncFrequency,
  WebsiteSyncWeekRangeMode,
} from "../models/WebsiteSyncConfig.js";
import { getIsoWeekKeyForCalendarDate } from "./website-sync-security.js";

const DAY_MS = 86_400_000;
const TIME_OF_DAY_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const RETRY_BACKOFF_MINUTES = [5, 15, 30] as const;

export interface ZonedDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  weekday: number; // 0 (Sun) .. 6 (Sat)
}

export interface ScheduleInput {
  enabled?: boolean;
  autoSyncEnabled: boolean;
  frequency: WebsiteSyncFrequency;
  daysOfWeek: number[];
  dayOfMonth: number;
  timeOfDay: string;
  timezone: string;
}

const WEEKDAY_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const WEEKDAY_SHORT = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export function assertValidTimezone(rawTimezone: string): string {
  const tz = (rawTimezone ?? "").trim() || "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    throw new HttpError(400, `Invalid IANA timezone: "${tz}".`);
  }
}

export function assertValidTimeOfDay(rawTime: string): {
  timeOfDay: string;
  hour: number;
  minute: number;
} {
  const trimmed = (rawTime ?? "").trim() || "06:00";
  const match = trimmed.match(TIME_OF_DAY_RE);
  if (!match) {
    throw new HttpError(
      400,
      'Invalid timeOfDay format. Expected 24-hour "HH:mm" (e.g. "06:00" or "21:30").'
    );
  }
  return {
    timeOfDay: trimmed,
    hour: Number(match[1]),
    minute: Number(match[2]),
  };
}

export function normalizeDaysOfWeek(days: number[] | undefined | null): number[] {
  const cleaned = Array.from(
    new Set(
      (days ?? [])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    )
  ).sort((a, b) => a - b);
  return cleaned.length > 0 ? cleaned : [1];
}

export function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const rawParts = fmt.formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of rawParts) {
    if (part.type !== "literal") {
      map[part.type] = Number(part.value);
    }
  }

  const year = map.year ?? date.getUTCFullYear();
  const month = map.month ?? date.getUTCMonth() + 1;
  const day = map.day ?? date.getUTCDate();
  const hour = (map.hour ?? 0) % 24;
  const minute = map.minute ?? 0;
  const second = map.second ?? 0;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  return { year, month, day, hour, minute, second, weekday };
}

export function zonedLocalTimeToUtc(params: {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number;
  minute: number;
  timeZone: string;
}): Date {
  const targetUtcAsLocalMs = Date.UTC(
    params.year,
    params.month - 1,
    params.day,
    params.hour,
    params.minute,
    0,
    0
  );

  // Iteration 1
  const probe1 = getZonedParts(new Date(targetUtcAsLocalMs), params.timeZone);
  const probe1LocalMs = Date.UTC(
    probe1.year,
    probe1.month - 1,
    probe1.day,
    probe1.hour,
    probe1.minute,
    0,
    0
  );
  let candidateMs = targetUtcAsLocalMs + (targetUtcAsLocalMs - probe1LocalMs);

  // Iteration 2 refines DST transition boundaries
  const probe2 = getZonedParts(new Date(candidateMs), params.timeZone);
  const probe2LocalMs = Date.UTC(
    probe2.year,
    probe2.month - 1,
    probe2.day,
    probe2.hour,
    probe2.minute,
    0,
    0
  );
  candidateMs += targetUtcAsLocalMs - probe2LocalMs;

  return new Date(candidateMs);
}

export function computeNextRunAt(
  input: ScheduleInput,
  fromDate: Date = new Date()
): Date | null {
  if (!input.autoSyncEnabled) {
    return null;
  }

  const timeZone = assertValidTimezone(input.timezone || "Asia/Kolkata");
  const { hour, minute } = assertValidTimeOfDay(input.timeOfDay || "06:00");
  const daysOfWeek = normalizeDaysOfWeek(input.daysOfWeek);
  const clampedDom = Math.min(31, Math.max(1, Number(input.dayOfMonth) || 1));

  const nowParts = getZonedParts(fromDate, timeZone);

  if (input.frequency === "daily") {
    for (let dayOffset = 0; dayOffset <= 2; dayOffset++) {
      const cal = new Date(
        Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + dayOffset)
      );
      const candidate = zonedLocalTimeToUtc({
        year: cal.getUTCFullYear(),
        month: cal.getUTCMonth() + 1,
        day: cal.getUTCDate(),
        hour,
        minute,
        timeZone,
      });
      if (candidate.getTime() > fromDate.getTime()) {
        return candidate;
      }
    }
  }

  if (input.frequency === "monthly") {
    for (let monthOffset = 0; monthOffset <= 3; monthOffset++) {
      const baseMonth = new Date(
        Date.UTC(nowParts.year, nowParts.month - 1 + monthOffset, 1)
      );
      const targetYear = baseMonth.getUTCFullYear();
      const targetMonthZero = baseMonth.getUTCMonth();
      const lastDayOfMonth = new Date(
        Date.UTC(targetYear, targetMonthZero + 1, 0)
      ).getUTCDate();
      const day = Math.min(clampedDom, lastDayOfMonth);

      const candidate = zonedLocalTimeToUtc({
        year: targetYear,
        month: targetMonthZero + 1,
        day,
        hour,
        minute,
        timeZone,
      });
      if (candidate.getTime() > fromDate.getTime()) {
        return candidate;
      }
    }
  }

  // "weekly" uses primary weekday [daysOfWeek[0]]; "custom_days" uses full set
  const targetWeekdays =
    input.frequency === "weekly" ? new Set([daysOfWeek[0]]) : new Set(daysOfWeek);

  for (let dayOffset = 0; dayOffset <= 8; dayOffset++) {
    const cal = new Date(
      Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + dayOffset)
    );
    if (!targetWeekdays.has(cal.getUTCDay())) {
      continue;
    }
    const candidate = zonedLocalTimeToUtc({
      year: cal.getUTCFullYear(),
      month: cal.getUTCMonth() + 1,
      day: cal.getUTCDate(),
      hour,
      minute,
      timeZone,
    });
    if (candidate.getTime() > fromDate.getTime()) {
      return candidate;
    }
  }

  return null;
}

export function resolveTargetWeekKey(
  now: Date = new Date(),
  rawTimezone: string = "Asia/Kolkata",
  weekRangeMode: WebsiteSyncWeekRangeMode = "previous_completed_week"
): string {
  const timeZone = assertValidTimezone(rawTimezone);
  const zoned = getZonedParts(now, timeZone);

  const calMs =
    weekRangeMode === "previous_completed_week"
      ? Date.UTC(zoned.year, zoned.month - 1, zoned.day) - 7 * DAY_MS
      : Date.UTC(zoned.year, zoned.month - 1, zoned.day);

  const targetCal = new Date(calMs);
  return getIsoWeekKeyForCalendarDate(
    targetCal.getUTCFullYear(),
    targetCal.getUTCMonth() + 1,
    targetCal.getUTCDate()
  );
}

function format12HourTime(timeOfDay: string): string {
  const match = (timeOfDay || "06:00").match(TIME_OF_DAY_RE);
  if (!match) return timeOfDay;
  const h24 = Number(match[1]);
  const m = match[2];
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m} ${period}`;
}

function formatTimezoneShort(timeZone: string): string {
  if (timeZone === "Asia/Kolkata" || timeZone === "Asia/Calcutta") {
    return "IST";
  }
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(new Date());
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value;
    return tzPart || timeZone;
  } catch {
    return timeZone;
  }
}

export function formatScheduleSummary(input: ScheduleInput): string {
  if (!input.autoSyncEnabled) {
    return "Manual publish only (auto-sync disabled)";
  }

  const timeStr = format12HourTime(input.timeOfDay || "06:00");
  const tzStr = formatTimezoneShort(input.timezone || "Asia/Kolkata");
  const days = normalizeDaysOfWeek(input.daysOfWeek);

  if (input.frequency === "daily") {
    return `Daily at ${timeStr} ${tzStr}`;
  }

  if (input.frequency === "monthly") {
    const dom = Math.min(31, Math.max(1, Number(input.dayOfMonth) || 1));
    return `Monthly on day ${dom} at ${timeStr} ${tzStr}`;
  }

  if (input.frequency === "custom_days") {
    const names = days.map((d) => WEEKDAY_SHORT[d] ?? "Mon");
    const joined =
      names.length === 2
        ? `${names[0]} & ${names[1]}`
        : names.join(", ");
    return `Every ${joined} at ${timeStr} ${tzStr}`;
  }

  const dayName = WEEKDAY_LONG[days[0]] ?? "Monday";
  return `Every ${dayName} at ${timeStr} ${tzStr}`;
}

export function computeSchedulerOutcome(params: {
  schedule: ScheduleInput;
  currentRetryCount: number;
  failedBranchIds: string[];
  totalTargets: number;
  now?: Date;
}): {
  nextRetryCount: number;
  nextPendingRetryBranchIds: string[];
  nextRunAt: Date | null;
  runStatus: "success" | "partial" | "failed";
} {
  const now = params.now ?? new Date();
  const failedCount = params.failedBranchIds.length;
  const succeededCount = Math.max(0, params.totalTargets - failedCount);

  const runStatus: "success" | "partial" | "failed" =
    failedCount === 0
      ? "success"
      : succeededCount > 0
        ? "partial"
        : "failed";

  if (failedCount > 0 && params.currentRetryCount < 3) {
    const backoffMins = RETRY_BACKOFF_MINUTES[params.currentRetryCount] ?? 30;
    return {
      nextRetryCount: params.currentRetryCount + 1,
      nextPendingRetryBranchIds: params.failedBranchIds,
      nextRunAt: new Date(now.getTime() + backoffMins * 60_000),
      runStatus,
    };
  }

  return {
    nextRetryCount: 0,
    nextPendingRetryBranchIds: [],
    nextRunAt: computeNextRunAt(params.schedule, now),
    runStatus,
  };
}
