// Runs inside a separate thread. See heavy.ts.
import { parentPort, workerData } from "node:worker_threads";
import { drawDesign } from "./design.ts";
import type { HeavyTask } from "./heavy.ts";
import { readableText } from "./html-text.ts";
import { checkUnpackedSize } from "./zip-size.ts";

const MAX_PAGES = 100;

async function run(task: HeavyTask) {
  switch (task.type) {
    case "pdf": {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(task.bytes));
      if (pdf.numPages > MAX_PAGES) throw new Error("Too many pages");
      return { text: (await extractText(pdf, { mergePages: true })).text };
    }
    case "docx": {
      checkUnpackedSize(task.bytes);
      const { default: mammoth } = await import("mammoth");
      return { text: (await mammoth.extractRawText({ buffer: Buffer.from(task.bytes) })).value };
    }
    case "html":
      return readableText(task.text);
    case "design":
      return drawDesign(task.spec, task.author);
  }
}

parentPort!.postMessage(await run(workerData as HeavyTask));
