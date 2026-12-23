"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Loading } from "../../../components/ui.tsx";

const MAX_SECONDS = 600;

/** Records in the browser. Nothing is sent until the user chooses to use the recording. */
export function Recorder({ onRecorded }: { onRecorded: (file: File) => Promise<string | void> }) {
  const recorder = useRef<MediaRecorder | null>(null);
  const [seconds, setSeconds] = useState<number>();
  const [recording, setRecording] = useState<{ file: File; url: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const active = seconds !== undefined;

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setSeconds((value) => (value === undefined ? value : value + 1)), 1000);
    return () => clearInterval(timer);
  }, [active]);
  useEffect(() => {
    if (seconds !== undefined && seconds >= MAX_SECONDS) recorder.current?.stop();
  }, [seconds]);
  // Leaving the page must turn the microphone off.
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((track) => track.stop()), []);
  useEffect(() => () => void (recording && URL.revokeObjectURL(recording.url)), [recording]);

  async function start() {
    setError(undefined);
    setRecording(undefined);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const current = new MediaRecorder(stream, { audioBitsPerSecond: 48_000 });
      const chunks: Blob[] = [];
      current.ondataavailable = (event) => chunks.push(event.data);
      current.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const file = new File(chunks, `Recording ${new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`, { type: current.mimeType });
        setRecording({ file, url: URL.createObjectURL(file) });
        setSeconds(undefined);
      };
      recorder.current = current;
      current.start();
      setSeconds(0);
    } catch {
      setError("We could not use the microphone. Allow it in your browser, or upload a recording instead.");
    }
  }

  if (busy) return <Loading label="Writing down your recording" />;
  return (
    <div className="flex flex-col items-start gap-4">
      {error && <Alert kind="error">{error}</Alert>}
      {active ? (
        <>
          <p role="timer" className="text-sm">
            Recording: {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} of 10:00
          </p>
          <Button onClick={() => recorder.current?.stop()}>Stop</Button>
        </>
      ) : (
        <Button variant={recording ? "secondary" : "primary"} onClick={() => void start()}>
          {recording ? "Record again" : "Start recording"}
        </Button>
      )}
      {recording && (
        <>
          <audio controls src={recording.url} className="w-full" />
          <Button
            onClick={async () => {
              setBusy(true);
              const message = await onRecorded(recording.file);
              setBusy(false);
              if (message) setError(message);
              else setRecording(undefined);
            }}
          >
            Turn into text
          </Button>
        </>
      )}
    </div>
  );
}
