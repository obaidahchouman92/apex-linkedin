import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import { type CarouselSpec, type DesignSpec, type InfographicSpec, THEME } from "@apex/shared";
import { PDFDocument } from "pdf-lib";
import satori, { type Font } from "satori";

// Draws infographics and carousel slides in the brand style. LinkedIn shows 4:5 pages largest on a phone.
const WIDTH = 1080;
const HEIGHT = 1350;
const HEADING = "Newsreader, NewsreaderExt";
const BODY = "Inter, InterExt";

type Style = Record<string, string | number>;
type Element = { type: string; props: { style: Style; children?: (Element | string)[] | string } };
const box = (style: Style, ...children: Element[]): Element => ({ type: "div", props: { style: { display: "flex", boxSizing: "border-box", ...style }, children } });
const label = (style: Style, value: string): Element => ({ type: "div", props: { style: { display: "flex", ...style }, children: clean(value) } });

/** Our fonts have no emoji, and an empty square looks broken. */
const clean = (value: string) => value.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").trim();

let fonts: Font[] | undefined;
function loadFonts(): Font[] {
  const { resolve } = createRequire(import.meta.url);
  const font = (name: string, file: string, weight: 400 | 500 | 600): Font => ({
    name,
    data: readFileSync(resolve(`@fontsource/${file}-normal.woff`)),
    weight,
  });
  return (fonts ??= [
    font("Inter", "inter/files/inter-latin-400", 400),
    font("Inter", "inter/files/inter-latin-600", 600),
    font("InterExt", "inter/files/inter-latin-ext-400", 400),
    font("InterExt", "inter/files/inter-latin-ext-600", 600),
    font("Newsreader", "newsreader/files/newsreader-latin-500", 500),
    font("NewsreaderExt", "newsreader/files/newsreader-latin-ext-500", 500),
  ]);
}

async function png(page: Element): Promise<Uint8Array> {
  const svg = await satori(page as unknown as Parameters<typeof satori>[0], { width: WIDTH, height: HEIGHT, fonts: loadFonts() });
  // All text is already shapes, so no fonts from this computer are needed.
  return new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng();
}

const bar = (): Element => box({ width: 120, height: 10, borderRadius: 5, backgroundColor: THEME.sky });
const page = (background: string, ...children: Element[]) =>
  box({ width: "100%", height: "100%", flexDirection: "column", padding: 72, backgroundColor: background, fontFamily: BODY }, ...children);

function infographic({ title, subtitle, points }: InfographicSpec, author: string): Element {
  return page(
    THEME["sky-50"],
    bar(),
    label({ marginTop: 24, fontFamily: HEADING, fontSize: 54, lineHeight: 1.1, color: THEME.ink }, title),
    ...(subtitle ? [label({ marginTop: 14, fontSize: 26, lineHeight: 1.35, color: THEME["text-muted"] }, subtitle)] : []),
    box(
      { flexDirection: "column", flexGrow: 1, justifyContent: "center", gap: 16, marginTop: 24, marginBottom: 24 },
      ...points.map(({ value, heading, text }) =>
        box(
          { alignItems: "center", padding: "20px 28px", gap: 24, borderRadius: 24, backgroundColor: THEME.surface, border: `2px solid ${THEME["sky-100"]}` },
          ...(value
            ? [label({ width: 170, flexShrink: 0, fontSize: value.length > 5 ? 28 : 50, fontWeight: 600, color: THEME["blue-dark"] }, value)]
            : []),
          box(
            { flexDirection: "column", flexGrow: 1, flexBasis: 0, gap: 8 },
            label({ fontSize: 29, fontWeight: 600, lineHeight: 1.2, color: THEME.ink }, heading),
            ...(text ? [label({ fontSize: 24, lineHeight: 1.35, color: THEME["text-muted"] }, text)] : []),
          ),
        ),
      ),
    ),
    label({ fontSize: 24, color: THEME["text-muted"] }, author),
  );
}

function carousel({ title, subtitle, slides, closing }: CarouselSpec, author: string): Element[] {
  const centered = (...children: Element[]) => box({ flexDirection: "column", flexGrow: 1, justifyContent: "center", gap: 36 }, ...children);
  const cover = page(
    THEME.ink,
    centered(
      bar(),
      label({ fontFamily: HEADING, fontSize: 88, lineHeight: 1.08, color: THEME.surface }, title),
      ...(subtitle ? [label({ fontSize: 36, lineHeight: 1.4, color: THEME["sky-200"] }, subtitle)] : []),
    ),
    label({ fontSize: 28, color: THEME["sky-100"] }, author),
  );
  const inner = slides.map(({ heading, text }, index) =>
    page(
      THEME.surface,
      label(
        { alignSelf: "flex-start", padding: "10px 26px", borderRadius: 100, backgroundColor: THEME["sky-100"], fontSize: 26, fontWeight: 600, color: THEME.navy },
        `${index + 1} of ${slides.length}`,
      ),
      centered(
        label({ fontFamily: HEADING, fontSize: 72, lineHeight: 1.12, color: THEME.ink }, heading),
        ...(text ? [label({ fontSize: 40, lineHeight: 1.45, color: THEME["text-muted"] }, text)] : []),
      ),
      label({ fontSize: 26, color: THEME["text-muted"] }, author),
    ),
  );
  if (!closing) return [cover, ...inner];
  const end = page(
    THEME["sky-100"],
    centered(bar(), label({ fontFamily: HEADING, fontSize: 76, lineHeight: 1.12, color: THEME.ink }, closing)),
    label({ fontSize: 28, color: THEME.navy }, author),
  );
  return [cover, ...inner, end];
}

/** An infographic is one PNG. A carousel is a PDF, plus one PNG per page for the preview. */
export async function drawDesign(spec: DesignSpec, author: string): Promise<{ pages: Uint8Array[]; pdf: Uint8Array | null }> {
  if (spec.kind === "infographic") return { pages: [await png(infographic(spec, author))], pdf: null };
  const pages: Uint8Array[] = [];
  const pdf = await PDFDocument.create();
  pdf.setTitle(spec.title);
  for (const slide of carousel(spec, author)) {
    const image = await png(slide);
    pages.push(image);
    pdf.addPage([WIDTH, HEIGHT]).drawImage(await pdf.embedPng(image), { x: 0, y: 0, width: WIDTH, height: HEIGHT });
  }
  return { pages, pdf: await pdf.save() };
}
