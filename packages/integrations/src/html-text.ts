import { type DefaultTreeAdapterTypes, parse } from "parse5";

type Node = DefaultTreeAdapterTypes.Node;

const SKIP = new Set(["script", "style", "noscript", "template", "svg", "nav", "header", "footer", "aside", "form", "iframe", "button", "head"]);
const BLOCK = new Set(["p", "div", "section", "article", "main", "h1", "h2", "h3", "h4", "h5", "h6", "li", "br", "tr", "blockquote", "pre", "ul", "ol", "table"]);

const children = (node: Node): Node[] => ("childNodes" in node ? node.childNodes : []);

/** The visible text of an article. Nothing on the page is run. */
export function readableText(html: string): { title: string; text: string } {
  const page = parse(html);
  const title = find(page, "title");
  const main = find(page, "article") ?? find(page, "main") ?? find(page, "body") ?? page;
  return { title: title ? collect(title, new Set()) : "", text: collect(main, SKIP) };
}

function find(node: Node, name: string): Node | null {
  if (node.nodeName === name) return node;
  for (const child of children(node)) {
    const found = find(child, name);
    if (found) return found;
  }
  return null;
}

function collect(root: Node, skip: Set<string>): string {
  const parts: string[] = [];
  const visit = (node: Node) => {
    if (skip.has(node.nodeName)) return;
    if (node.nodeName === "#text") parts.push((node as DefaultTreeAdapterTypes.TextNode).value.replace(/\s+/g, " "));
    const block = BLOCK.has(node.nodeName);
    if (block) parts.push("\n");
    children(node).forEach(visit);
    if (block) parts.push("\n");
  };
  visit(root);
  return parts.join("").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n\n").trim();
}
