/** Formats a time that is already on the user's clock, so no time zone conversion happens here. */
export function formatLocal(local: string, options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" }) {
  return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${local}:00Z`));
}
