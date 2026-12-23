import { redirect } from "next/navigation";
import { currentUser } from "../../../lib/session.ts";
import { Calendar } from "./calendar.tsx";

export default async function CalendarPage() {
  const me = await currentUser();
  if (!me) redirect("/login");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: me.timeZone }).format(new Date());
  return <Calendar today={today} timeZone={me.timeZone} />;
}
