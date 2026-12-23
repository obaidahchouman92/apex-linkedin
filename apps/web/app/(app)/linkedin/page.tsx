import { redirect } from "next/navigation";
import { PageHeader } from "../../../components/ui.tsx";
import { currentUser } from "../../../lib/session.ts";
import { ConnectionCard } from "./connection-card.tsx";

type Props = { searchParams: Promise<{ result?: string | string[] }> };

export default async function LinkedInPage({ searchParams }: Props) {
  const me = await currentUser();
  if (!me) redirect("/login");
  const { result } = await searchParams;
  return (
    <>
      <PageHeader title="LinkedIn" />
      <ConnectionCard isDemo={me.isDemo} timeZone={me.timeZone} result={typeof result === "string" ? result : undefined} />
    </>
  );
}
