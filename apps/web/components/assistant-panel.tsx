"use client";

import { useRef, useState } from "react";
import { AssistantChat } from "./assistant-chat.tsx";
import { Button } from "./ui.tsx";

/** Opens the assistant beside any page. The browser's own dialog handles focus and the Escape key. */
export function AssistantPanel() {
  const dialog = useRef<HTMLDialogElement>(null);
  // Loaded on first use, then kept, so the conversation stays when the panel closes.
  const [used, setUsed] = useState(false);

  return (
    <>
      <Button
        className="fixed right-5 bottom-5 z-10 shadow-lg"
        onClick={() => {
          setUsed(true);
          dialog.current?.showModal();
        }}
      >
        Ask the assistant
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="assistant-title"
        className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md bg-surface text-ink backdrop:bg-ink/40"
      >
        <div className="flex h-full flex-col gap-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="assistant-title" className="font-heading text-2xl">
              Assistant
            </h2>
            <Button variant="secondary" onClick={() => dialog.current?.close()}>
              Close
            </Button>
          </div>
          {used && <AssistantChat />}
        </div>
      </dialog>
    </>
  );
}
