import { useEffect, useState } from "react";
import { EditorContent, mergeAttributes, Node, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type Editor, type JSONContent, type NodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import {
  Bold,
  Heading2,
  Heading3,
  Heading4,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";
import { cn } from "@/lib/format";
import { useMediaUrl } from "@/lib/media-url";
import type { RichDoc } from "@/lib/types";
import { MediaPicker } from "./media-picker";

/** Image node that stores only the media-library id (plus alt/caption), never a URL. */
function ImageView({ node, selected }: NodeViewProps) {
  const url = useMediaUrl(node.attrs.mediaId as string);
  return (
    <NodeViewWrapper as="figure" className={cn("my-4", selected && "rounded-lg outline outline-2 outline-primary")} data-drag-handle>
      {url ? <img src={url} alt={(node.attrs.alt as string) ?? ""} className="w-full rounded-lg" /> : <div className="flex aspect-[16/9] items-center justify-center rounded-lg bg-surface-track text-[12px] text-muted">Loading image…</div>}
      {node.attrs.caption ? <figcaption className="mt-1.5 text-center text-[12.5px] text-muted">{node.attrs.caption as string}</figcaption> : null}
    </NodeViewWrapper>
  );
}

const LibraryImage = Node.create({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { mediaId: { default: null }, alt: { default: null }, caption: { default: null } };
  },
  parseHTML() {
    return [{ tag: "figure[data-media-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["figure", mergeAttributes({ "data-media-id": HTMLAttributes.mediaId })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
});

/** Attributes the server accepts per node (app/mfm/shared/rich-text.ts). Everything else is dropped before saving. */
const ALLOWED_ATTRS: Record<string, string[]> = {
  heading: ["level"],
  orderedList: ["start"],
  image: ["mediaId", "alt", "caption"],
  tableCell: ["colspan", "rowspan"],
  tableHeader: ["colspan", "rowspan"],
};

export function cleanDoc(node: unknown): RichDoc {
  const walk = (n: unknown): unknown => {
    if (!n || typeof n !== "object") return n;
    const src = n as { type: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: unknown[]; text?: string };
    const out: Record<string, unknown> = { type: src.type };
    if (src.text !== undefined) out.text = src.text;
    const keep = ALLOWED_ATTRS[src.type];
    if (keep && src.attrs) {
      const attrs = Object.fromEntries(Object.entries(src.attrs).filter(([k, v]) => keep.includes(k) && v !== null && v !== undefined));
      if (Object.keys(attrs).length) out.attrs = attrs;
    }
    if (src.marks?.length) out.marks = src.marks.map((m) => (m.type === "link" ? { type: "link", attrs: { href: m.attrs?.href } } : { type: m.type }));
    if (src.content) out.content = src.content.map(walk);
    return out;
  };
  const doc = walk(node) as RichDoc;
  return { type: "doc", content: doc?.content ?? [] };
}

function Tool({ onClick, active, label, children, disabled }: { onClick: () => void; active?: boolean; label: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn("flex h-8 w-8 items-center justify-center rounded-md text-secondary transition-colors hover:bg-surface-track hover:text-foreground disabled:opacity-40 [&>svg]:h-4 [&>svg]:w-4", active && "bg-primary-surface text-primary-deep")}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const link = () => {
    const prev = editor.getAttributes("link").href as string | undefined;
    const href = window.prompt("Link address (https://…, mailto:, or /page)", prev ?? "https://");
    if (href === null) return;
    if (!href.trim()) editor.chain().focus().unsetLink().run();
    else if (/^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(href.trim())) editor.chain().focus().extendMarkRange("link").setLink({ href: href.trim() }).run();
    else window.alert("Use an https:// link, mailto:, tel: or a site path like /contact.");
  };
  return (
    <div role="toolbar" aria-label="Formatting" className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 border-b border-border-row bg-surface/95 px-2 py-1.5 backdrop-blur">
      <Tool label="Heading 2" active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 /></Tool>
      <Tool label="Heading 3" active={editor.isActive("heading", { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}><Heading3 /></Tool>
      <Tool label="Heading 4" active={editor.isActive("heading", { level: 4 })} onClick={() => editor.chain().focus().toggleHeading({ level: 4 }).run()}><Heading4 /></Tool>
      <span className="mx-1 h-5 w-px bg-border" />
      <Tool label="Bold" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}><Bold /></Tool>
      <Tool label="Italic" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic /></Tool>
      <Tool label="Underline" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}><UnderlineIcon /></Tool>
      <Tool label="Strikethrough" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough /></Tool>
      <Tool label="Link" active={editor.isActive("link")} onClick={link}><Link2 /></Tool>
      <span className="mx-1 h-5 w-px bg-border" />
      <Tool label="Bulleted list" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}><List /></Tool>
      <Tool label="Numbered list" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered /></Tool>
      <Tool label="Quote" active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote /></Tool>
      <Tool label="Divider" onClick={() => editor.chain().focus().setHorizontalRule().run()}><Minus /></Tool>
      <Tool label="Image from library" onClick={onImage}><ImagePlus /></Tool>
      <Tool label="Table" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon /></Tool>
      <span className="mx-1 h-5 w-px bg-border" />
      <Tool label="Undo" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}><Undo2 /></Tool>
      <Tool label="Redo" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}><Redo2 /></Tool>
    </div>
  );
}

export function RichEditor({ value, onChange, dir = "ltr", placeholder, editable = true }: { value: RichDoc; onChange?: (doc: RichDoc) => void; dir?: "ltr" | "rtl"; placeholder?: string; editable?: boolean }) {
  const [picking, setPicking] = useState(false);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3, 4] }, codeBlock: false }),
      Underline,
      Link.configure({ openOnClick: false, autolink: false, HTMLAttributes: { rel: "noopener noreferrer" } }),
      Placeholder.configure({ placeholder: placeholder ?? "Start writing…" }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      LibraryImage,
    ],
    content: value as JSONContent,
    editable,
    editorProps: { attributes: { class: "prose-editor px-6 py-6", dir, lang: dir === "rtl" ? "ar" : "en", "aria-label": "Article body" } },
    onUpdate: ({ editor: e }) => onChange?.(cleanDoc(e.getJSON())),
  });

  // Switching language swaps the document; keep the editor in step without re-creating it.
  useEffect(() => {
    if (!editor) return;
    const current = JSON.stringify(cleanDoc(editor.getJSON()));
    if (current !== JSON.stringify(cleanDoc(value))) editor.commands.setContent(value as JSONContent, false);
    editor.view.dom.setAttribute("dir", dir);
    editor.view.dom.setAttribute("lang", dir === "rtl" ? "ar" : "en");
  }, [editor, value, dir]);

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  if (!editor) return null;
  return (
    <div className="rounded-card border border-border bg-surface">
      {editable ? <Toolbar editor={editor} onImage={() => setPicking(true)} /> : null}
      <EditorContent editor={editor} />
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(m) => editor.chain().focus().insertContent({ type: "image", attrs: { mediaId: m.id, alt: (dir === "rtl" ? m.altAr : m.altEn) ?? null, caption: (dir === "rtl" ? m.captionAr : m.captionEn) ?? null } }).run()}
      />
    </div>
  );
}
