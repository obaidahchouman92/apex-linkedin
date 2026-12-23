import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { detectUpload, documentText } from "./files.ts";
import { runHeavy } from "./heavy.ts";
import { readableText } from "./html-text.ts";
import { docxWith, pdfWith, zip } from "./test-files.ts";
import { checkUnpackedSize } from "./zip-size.ts";

describe("file types", () => {
  it("goes by content, not by name", async () => {
    expect(await detectUpload(await pdfWith("x"))).toEqual({ kind: "pdf" });
    expect(await detectUpload(docxWith("x"))).toEqual({ kind: "docx" });
    expect(await detectUpload(Buffer.from("# Notes"))).toEqual({ kind: "text" });
    expect(await detectUpload(Buffer.from("1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104428581021853806701ffffffffffffff", "hex"))).toMatchObject({ kind: "audio" });
  });
  it("refuses programs, other archives and binary data", async () => {
    expect(await detectUpload(Buffer.from("MZ\x90\x00".padEnd(200, "\0"), "latin1"))).toBeNull();
    expect(await detectUpload(zip({ "a.txt": "hello" }))).toBeNull();
    expect(await detectUpload(Buffer.from([0xff, 0xfe, 0x00, 0x81]))).toBeNull();
    expect(await detectUpload(Buffer.from("GIF89a".padEnd(40, "\0"), "latin1"))).toBeNull();
  });
});

describe("documents", () => {
  it("reads PDF, DOCX and text files", async () => {
    expect(await documentText("pdf", await pdfWith("Revenue grew"))).toContain("Revenue grew");
    expect(await documentText("docx", docxWith("Client story"))).toBe("Client story");
    expect(await documentText("docx", docxWith("Client story", { compress: true }))).toBe("Client story");
    expect(await documentText("text", Buffer.from("Plain\n\n\n\nnotes"))).toBe("Plain\n\nnotes");
  }, 20_000);

  it("refuses a small file that unpacks to a huge one", async () => {
    await expect(documentText("docx", docxWith("bomb", { claimedSize: 60 * 1024 * 1024 }))).rejects.toThrow("too large when unpacked");
  });
  it("measures the real size, because a file can lie about it", async () => {
    const huge = docxWith(" ".repeat(60 * 1024 * 1024), { compress: true, claimedSize: 1_000 });
    expect(huge.length).toBeLessThan(100_000);
    const start = performance.now();
    await expect(documentText("docx", huge)).rejects.toThrow("too large when unpacked");
    expect(performance.now() - start).toBeLessThan(10_000);
    // Many parts that are small on their own count together.
    const parts = Object.fromEntries([1, 2, 3].map((n) => [`${n}.xml`, "x".repeat(400)]));
    expect(() => checkUnpackedSize(zip(parts, { compress: true, claimedSize: 1 }), 1_000)).toThrow("too large when unpacked");
    expect(() => checkUnpackedSize(zip(parts, { compress: true }), 1_200)).not.toThrow();
  }, 20_000);
  it("refuses a DOCX whose file list could be read in two ways", () => {
    const file = docxWith("x");
    const change = (offset: number, value: number) => {
      const copy = Buffer.from(file);
      copy.writeUInt16LE(value, file.length - 22 + offset);
      return copy;
    };
    expect(() => checkUnpackedSize(file)).not.toThrow();
    for (const hostile of [Buffer.concat([Buffer.from("extra"), file]), change(4, 0xffff), change(8, 9), change(10, 0xffff), change(16, 0xffff), file.subarray(0, 100)]) {
      expect(() => checkUnpackedSize(hostile)).toThrow("damaged");
    }
  });
  it("refuses damaged and very long PDFs", async () => {
    await expect(documentText("pdf", Buffer.from("%PDF-1.7 broken"))).rejects.toThrow();
    const long = await PDFDocument.create();
    for (let i = 0; i < 101; i += 1) long.addPage();
    await expect(documentText("pdf", await long.save())).rejects.toThrow("Too many pages");
  }, 20_000);
  it("stops work that takes too long", async () => {
    await expect(runHeavy({ type: "html", text: "<p>x</p>" }, 1)).rejects.toThrow("too long");
  });
});

it("keeps only the article text of a page", () => {
  const html = `<title>My title</title><nav>Menu</nav><article><h1>Head</h1><p>One  <b>two</b></p><script>steal()</script><p>Three</p></article><footer>Foot</footer>`;
  expect(readableText(html)).toEqual({ title: "My title", text: "Head\n\nOne two\n\nThree" });
});

it("draws an infographic as one PNG and a carousel as a PDF with one page per slide", async () => {
  const points = [1, 2].map((n) => ({ value: `${n}`, heading: "Heading", text: "Text" }));
  const slides = [1, 2, 3].map((n) => ({ heading: `Slide ${n}`, text: "Text" }));
  const [image, document] = await Promise.all([
    runHeavy({ type: "design", author: "A", spec: { kind: "infographic", title: "T", subtitle: "", points } }),
    runHeavy({ type: "design", author: "A", spec: { kind: "carousel", title: "T", subtitle: "", slides, closing: "End" } }),
  ]);
  expect(image.pdf).toBeNull();
  expect(await detectUpload(image.pages[0]!)).toMatchObject({ mimeType: "image/png" });
  // Cover, three slides and the closing page.
  expect(document.pages).toHaveLength(5);
  expect((await PDFDocument.load(document.pdf!)).getPageCount()).toBe(5);
}, 30_000);
