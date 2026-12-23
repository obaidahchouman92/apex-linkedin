import Image from "next/image";
import logo from "../../../docs/brand/apex-logo.svg";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-8 px-6 py-16">
      <Image src={logo} alt="APEX" className="h-14 w-auto self-start" priority />
      <h1 className="font-heading text-4xl leading-none sm:text-5xl">AI-powered LinkedIn content, approved by you</h1>
      <p className="text-muted">This application is being built. Sign-in is coming next.</p>
    </main>
  );
}
