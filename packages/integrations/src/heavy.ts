import { Worker } from "node:worker_threads";
import type { DesignSpec } from "@apex/shared";

/** Work on files that could be broken or hostile, or that would block other requests. */
export type HeavyTask =
  | { type: "pdf"; bytes: Uint8Array }
  | { type: "docx"; bytes: Uint8Array }
  | { type: "html"; text: string }
  | { type: "design"; spec: DesignSpec; author: string };
export type HeavyResult = {
  pdf: { text: string };
  docx: { text: string };
  html: { title: string; text: string };
  design: { pages: Uint8Array[]; pdf: Uint8Array | null };
};

const TIMEOUT_MS = 20_000;
const MAX_PARALLEL = 2;
const MAX_WAITING = 20;

let running = 0;
const waiting: (() => void)[] = [];

/** Runs one task in its own thread, with a time and memory limit and without our settings. */
export async function runHeavy<T extends HeavyTask>(task: T, timeoutMs = TIMEOUT_MS): Promise<HeavyResult[T["type"]]> {
  if (running >= MAX_PARALLEL) {
    if (waiting.length >= MAX_WAITING) throw new Error("Too many files are being processed");
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  running += 1;
  // The file name changes when the app is built.
  const file = import.meta.url.endsWith(".ts") ? "./heavy-worker.ts" : "./heavy-worker.js";
  const worker = new Worker(new URL(file, import.meta.url), {
    workerData: task,
    // The thread cannot see passwords or keys, even if a file manages to run code in it.
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 256 },
    stdout: true,
    stderr: true,
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("The file took too long to process")), timeoutMs);
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("The file could not be processed")));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
    running -= 1;
    waiting.shift()?.();
  }
}
