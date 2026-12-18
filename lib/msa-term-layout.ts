import source from "./msa-general-terms.json" with { type: "json" };

type SourceBlock = { style: string; text: string };
export type MsaTermBlock = SourceBlock & {
  kind: "title" | "article" | "clause" | "list" | "paragraph" | "notice";
  label?: string;
};

// Word stores these numbers in its list definitions, outside paragraph text.
// Restore the reference contract's labels at render time, without changing the
// frozen terms or their integrity hash. These four articles have unnumbered prose.
const unnumberedArticles = new Set([17, 18, 19, 21]);
const key = (block: SourceBlock) => `${block.style}:${block.text.trim()}`;
const reference = new Map<string, Omit<MsaTermBlock, "style" | "text">>();
let article = 0;
let clause = 0;
let letter = 0;
for (const block of source.blocks) {
  let layout: Omit<MsaTermBlock, "style" | "text">;
  if (["EXHIBIT A", "GENERAL TERMS AND CONDITIONS"].includes(block.text.trim()))
    layout = { kind: "title" };
  else if (block.style === "Heading 1") {
    article++;
    clause = 0;
    letter = 0;
    layout = { kind: "article", label: `ARTICLE ${article}` };
  } else if (block.text.startsWith("THE OWNER IS RESPONSIBLE"))
    layout = { kind: "notice" };
  else if (block.style === "Heading 2") {
    letter = 0;
    layout = unnumberedArticles.has(article)
      ? { kind: "paragraph" }
      : { kind: "clause", label: `${article}.${++clause}` };
  } else if (article && clause)
    layout = { kind: "list", label: `(${String.fromCharCode(97 + letter++)})` };
  else layout = { kind: "paragraph" };
  reference.set(key(block), layout);
}

export function msaTermLayout(blocks: readonly SourceBlock[]): MsaTermBlock[] {
  let article = 0,
    clause = 0;
  return blocks.map((block) => {
    const existing = reference.get(key(block));
    if (block.style === "Heading 1" && existing?.kind !== "title") {
      article++;
      clause = 0;
    } else if (block.style === "Heading 2") clause++;
    const layout: Omit<MsaTermBlock, "style" | "text"> =
      existing ||
      (block.style === "Heading 1"
        ? { kind: "article", label: `ARTICLE ${article}` }
        : block.style === "Heading 2" && !unnumberedArticles.has(article)
          ? { kind: "clause", label: `${article}.${clause}` }
          : { kind: "paragraph" });
    return { ...block, ...layout };
  });
}
