import { type Db, lastHeartbeat, system, WORKER_SERVICE } from "@apex/db";
import type { EmailSender } from "@apex/integrations";

const HOUR_MS = 3_600_000;
const MAX_EMAILS_PER_HOUR = 10;
/** The email service allows 100 a day, and account emails need their share. */
const MAX_EMAILS_PER_DAY = 40;
export const WORKER_SILENT_MS = 3 * 60_000;
const REPEAT_MS = 6 * HOUR_MS;

export type AlertDeps = { db: Db; email: EmailSender; to: string; appUrl: string; now?: () => Date };

const TEXT = {
  publication_failed: { subject: "A post could not be published", text: "A publication failed." },
  publication_unknown: {
    subject: "Check LinkedIn: a post has an unknown outcome",
    text: "We could not confirm whether a post was published. It will not be sent again until someone checks LinkedIn.",
  },
};

/** Alerts contain no post text, names or error details. The link requires sign-in. */
function message(to: string, subject: string, lines: string[], link: string) {
  return { to, subject: `[APEX] ${subject}`, text: [...lines, "", `Open the app: ${link}`].join("\n") };
}

/** Emails new publication problems: at most 10 an hour and 40 a day, and then one summary an hour. */
export async function sendPublicationAlerts({ db, email, to, appUrl, now = () => new Date() }: AlertDeps): Promise<void> {
  const pending = await system.alerts.unsent(db);
  if (pending.length === 0) return;
  const link = `${appUrl}/posts?status=failed`;
  const anHourAgo = new Date(now().getTime() - HOUR_MS);

  const aDayAgo = new Date(now().getTime() - 24 * HOUR_MS);

  const thisHour = MAX_EMAILS_PER_HOUR - (await system.alerts.countSentSince(db, anHourAgo, false));
  const today = MAX_EMAILS_PER_DAY - (await system.alerts.countSentSince(db, aDayAgo, false));
  const room = Math.max(0, Math.min(thisHour, today));
  for (const alert of pending.slice(0, room)) {
    const { subject, text } = TEXT[alert.kind as keyof typeof TEXT];
    const lines = [text, "", `Time: ${alert.createdAt.toISOString()}`, `Reference: ${alert.reference}`];
    await email.send(message(to, subject, lines, link));
    await system.alerts.markSent(db, [alert.id], now(), false);
  }

  const rest = pending.slice(room);
  if (rest.length === 0 || (await system.alerts.countSentSince(db, anHourAgo, true)) > 0) return;
  const lines = [`${rest.length} more publications need attention.`, "No more than one summary is sent each hour."];
  await email.send(message(to, `${rest.length} more publications need attention`, lines, link));
  await system.alerts.markSent(db, rest.map((alert) => alert.id), now(), true);
}

/** Runs in the API, because a stopped worker cannot report itself. */
export async function checkWorker({ db, email, to, appUrl, now = () => new Date() }: AlertDeps, startedAt: Date) {
  const time = now();
  const seen = await lastHeartbeat(db, WORKER_SERVICE);
  // After our own start, the worker gets a few minutes to report as well.
  const lastSign = seen && seen > startedAt ? seen : startedAt;
  const silent = time.getTime() - lastSign.getTime() > WORKER_SILENT_MS;
  const latest = await system.alerts.latestWorkerAlert(db);
  const reported = latest?.kind === "worker_stopped";

  if (silent) {
    if (reported && latest.sentAt && time.getTime() - latest.sentAt.getTime() < REPEAT_MS) return;
    const lines = [
      "The background worker has stopped or cannot do its work. Scheduled posts are not being sent.",
      "",
      `Last sign of life: ${seen?.toISOString() ?? "never"}`,
    ];
    await email.send(message(to, "The worker has stopped", lines, appUrl));
    await system.alerts.recordWorkerAlert(db, "worker_stopped", time);
  } else if (reported && seen && time.getTime() - seen.getTime() <= WORKER_SILENT_MS) {
    const lines = ["The background worker is running again. Posts that were due are being sent now."];
    await email.send(message(to, "The worker is running again", lines, appUrl));
    await system.alerts.recordWorkerAlert(db, "worker_recovered", time);
  }
}
