import { redirect } from "next/navigation";
import { TextLink } from "../../../components/auth-form.tsx";
import { Alert, Card, Empty } from "../../../components/ui.tsx";
import { currentUser } from "../../../lib/session.ts";

export default async function DashboardPage() {
  const me = await currentUser();
  if (!me) redirect("/login");
  return (
    <>
      <h1 className="font-heading text-3xl">Welcome, {me.name}</h1>
      {!me.twoFactorEnabled && !me.isDemo && (
        <Alert kind="info">
          Protect your account with an authenticator app. <TextLink href="/security">Turn on 2FA</TextLink>
        </Alert>
      )}
      <Card title="Your content">
        <Empty>Posts, scheduling and analytics are not built yet.</Empty>
      </Card>
    </>
  );
}
