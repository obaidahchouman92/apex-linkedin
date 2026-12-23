import { redirect } from "next/navigation";
import { currentUser } from "../../../../lib/session.ts";
import { PostEditor } from "./post-editor.tsx";

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) redirect("/login");
  return <PostEditor id={encodeURIComponent((await params).id)} name={me.name} timeZone={me.timeZone} />;
}
