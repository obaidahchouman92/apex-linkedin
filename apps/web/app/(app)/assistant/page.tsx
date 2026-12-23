import { AssistantChat } from "../../../components/assistant-chat.tsx";
import { PageHeader } from "../../../components/ui.tsx";

export const metadata = { title: "Assistant" };

export default function AssistantPage() {
  return (
    <>
      <PageHeader title="Assistant" />
      <div className="flex h-[70dvh] min-h-96 flex-col rounded-card border border-line bg-surface p-5">
        <AssistantChat />
      </div>
    </>
  );
}
