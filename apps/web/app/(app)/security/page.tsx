import { redirect } from "next/navigation";
import { currentUser } from "../../../lib/session.ts";
import { PasswordCard, SessionsCard } from "./account-cards.tsx";
import { TwoFactorCard } from "./two-factor-card.tsx";

export default async function SecurityPage() {
  const me = await currentUser();
  if (!me) redirect("/login");
  return (
    <>
      <h1 className="font-heading text-3xl">Security</h1>
      <TwoFactorCard enabled={me.twoFactorEnabled} isDemo={me.isDemo} />
      <PasswordCard isDemo={me.isDemo} />
      <SessionsCard timeZone={me.timeZone} />
    </>
  );
}
