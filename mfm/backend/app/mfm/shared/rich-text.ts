import { z } from "zod";

/**
 * The article body is a ProseMirror/TipTap document (JSON), never raw HTML. It is checked against
 * an allow-list of nodes, attributes and marks on the way IN, so a stored body only ever contains
 * structure the public renderer knows how to escape. Anything else is rejected with a path, not
 * silently dropped.
 */

const NODES = new Set([
  "doc",
  "paragraph",
  "heading",
  "text",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "hardBreak",
  "horizontalRule",
  "image",
  "table",
  "tableRow",
  "tableHeader",
  "tableCell",
]);
const MARKS = new Set(["bold", "italic", "underline", "strike", "code", "link"]);
const ATTRS: Record<string, string[]> = {
  heading: ["level"],
  orderedList: ["start"],
  image: ["mediaId", "alt", "caption"],
  tableCell: ["colspan", "rowspan"],
  tableHeader: ["colspan", "rowspan"],
};
const SAFE_HREF = /^(https?:\/\/|mailto:|tel:|\/(?![/\\])|#)/i; // `/\x` is treated like `//x` by browsers
const MAX_NODES = 5000;

type Issue = { path: (string | number)[]; message: string };

export function richDocIssues(doc: unknown): Issue[] {
  const issues: Issue[] = [];
  let count = 0;
  const walk = (node: unknown, path: (string | number)[]): void => {
    if (++count > MAX_NODES) {
      if (count === MAX_NODES + 1) issues.push({ path, message: "Document is too large" });
      return;
    }
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      issues.push({ path, message: "Invalid node" });
      return;
    }
    const n = node as { type?: unknown; text?: unknown; attrs?: unknown; marks?: unknown; content?: unknown };
    if (typeof n.type !== "string" || !NODES.has(n.type)) {
      issues.push({ path: [...path, "type"], message: `Node type "${String(n.type)}" is not allowed` });
      return;
    }
    for (const k of Object.keys(n)) {
      if (!["type", "text", "attrs", "marks", "content"].includes(k)) issues.push({ path: [...path, k], message: "Unexpected field" });
    }
    if (n.type === "text" && (typeof n.text !== "string" || n.text.length > 20_000)) {
      issues.push({ path: [...path, "text"], message: "Invalid text" });
    }
    const attrs = (n.attrs ?? {}) as Record<string, unknown>;
    if (typeof attrs !== "object" || Array.isArray(attrs)) issues.push({ path: [...path, "attrs"], message: "Invalid attributes" });
    for (const k of Object.keys(attrs)) {
      if (!(ATTRS[n.type] ?? []).includes(k)) issues.push({ path: [...path, "attrs", k], message: "Attribute not allowed" });
    }
    if (n.type === "heading") {
      const level = attrs.level;
      if (!Number.isInteger(level) || (level as number) < 2 || (level as number) > 4) {
        issues.push({ path: [...path, "attrs", "level"], message: "Headings inside an article are levels 2 to 4" });
      }
    }
    if (n.type === "image" && !(typeof attrs.mediaId === "string" && attrs.mediaId.length > 0)) {
      issues.push({ path: [...path, "attrs", "mediaId"], message: "Images must come from the media library" });
    }
    for (const k of ["alt", "caption"]) {
      if (attrs[k] !== undefined && attrs[k] !== null && (typeof attrs[k] !== "string" || (attrs[k] as string).length > 300)) {
        issues.push({ path: [...path, "attrs", k], message: "Invalid text" });
      }
    }
    if (n.marks !== undefined) {
      if (!Array.isArray(n.marks)) issues.push({ path: [...path, "marks"], message: "Invalid marks" });
      else
        n.marks.forEach((m: unknown, i) => {
          const mark = (m ?? {}) as { type?: unknown; attrs?: Record<string, unknown> };
          if (typeof mark.type !== "string" || !MARKS.has(mark.type)) {
            issues.push({ path: [...path, "marks", i], message: `Mark "${String(mark.type)}" is not allowed` });
          } else if (mark.type === "link") {
            const href = mark.attrs?.href;
            if (!(typeof href === "string" && href.length <= 500 && SAFE_HREF.test(href))) {
              issues.push({ path: [...path, "marks", i, "attrs", "href"], message: "Links must be http(s), mailto, tel or a site path" });
            }
          }
        });
    }
    if (n.content !== undefined) {
      if (!Array.isArray(n.content)) issues.push({ path: [...path, "content"], message: "Invalid content" });
      else n.content.forEach((c, i) => walk(c, [...path, "content", i]));
    }
  };
  walk(doc, []);
  return issues;
}

export const richDocSchema = z
  .object({ type: z.literal("doc"), content: z.array(z.unknown()) })
  .passthrough()
  .superRefine((doc, ctx) => {
    for (const i of richDocIssues(doc)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: i.path, message: i.message });
  });

export type RichDoc = { type: "doc"; content: unknown[] };
export const EMPTY_DOC: RichDoc = { type: "doc", content: [] };

/** Plain text of a document, for reading time, search and empty checks. */
export function plainText(doc: unknown): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object") return;
    const node = n as { type?: string; text?: string; content?: unknown[] };
    if (node.type === "text" && typeof node.text === "string") out.push(node.text);
    if (Array.isArray(node.content)) {
      node.content.forEach(walk);
      out.push(" ");
    }
  };
  walk(doc);
  return out.join("").replace(/\s+/g, " ").trim();
}

/** Minutes to read at about 220 words per minute, at least 1 for any text. */
export function readingMinutes(doc: unknown): number {
  const words = plainText(doc).split(" ").filter(Boolean).length;
  return words === 0 ? 0 : Math.max(1, Math.round(words / 220));
}

/** Every media-library id a document references (images), for usage tracking. */
export function mediaIdsIn(doc: unknown): string[] {
  const ids = new Set<string>();
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object") return;
    const node = n as { type?: string; attrs?: { mediaId?: unknown }; content?: unknown[] };
    if (node.type === "image" && typeof node.attrs?.mediaId === "string") ids.add(node.attrs.mediaId);
    node.content?.forEach(walk);
  };
  walk(doc);
  return [...ids];
}
