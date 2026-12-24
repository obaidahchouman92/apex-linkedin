import { RuleError } from "./rule-error.ts";

/**
 * Turns a time on the user's clock into an exact moment.
 * When clocks go forward, some times do not exist, and we say so instead of guessing.
 * When clocks go back, a time happens twice, and we use the first one.
 */
export function toInstant(localTime: string, timeZone: string): Date {
  let local: Temporal.PlainDateTime;
  try {
    local = Temporal.PlainDateTime.from(localTime, { overflow: "reject" });
  } catch {
    throw new RuleError("invalid", "That date does not exist.");
  }
  const zoned = local.toZonedDateTime(timeZone, { disambiguation: "earlier" });
  if (!zoned.toPlainDateTime().equals(local)) {
    throw new RuleError("invalid", "That time does not exist, because the clocks go forward. Choose another time.");
  }
  return new Date(zoned.epochMilliseconds);
}

export function toLocalTime(date: Date, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime()
    .toString({ smallestUnit: "minute" });
}

/** The date on the user's calendar at this moment, like 2027-03-08. */
export const localDay = (date: Date, timeZone: string): string => toLocalTime(date, timeZone).slice(0, 10);

/** The last `count` dates on the user's calendar, ending today, and the moment the first one began. */
export function lastDays(count: number, timeZone: string, now: Date): { dates: string[]; since: Date } {
  const first = Temporal.PlainDate.from(localDay(now, timeZone)).subtract({ days: count - 1 });
  return {
    dates: Array.from({ length: count }, (_, index) => first.add({ days: index }).toString()),
    since: new Date(first.toZonedDateTime(timeZone).epochMilliseconds),
  };
}

/** The first moment of a month, and of the next one, on the user's clock. */
export function monthRange(month: string, timeZone: string): { from: Date; to: Date } {
  const first = Temporal.PlainYearMonth.from(month).toPlainDate({ day: 1 });
  const start = (date: Temporal.PlainDate) => new Date(date.toZonedDateTime(timeZone).epochMilliseconds);
  return { from: start(first), to: start(first.add({ months: 1 })) };
}
