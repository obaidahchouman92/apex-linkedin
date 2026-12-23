import { redirect } from "next/navigation";
import { currentUser } from "../../../../lib/session.ts";
import { NewPost } from "./new-post.tsx";

export default async function NewPostPage() {
  const me = await currentUser();
  if (!me) redirect("/login");
  return <NewPost name={me.name} />;
}
