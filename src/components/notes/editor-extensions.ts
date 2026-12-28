import { Extension, Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: { toggleCallout: () => ReturnType };
    lineHeight: { setLineHeight: (value: string | null) => ReturnType };
    fontSize: { setFontSize: (value: string | null) => ReturnType };
  }
}

/** Highlighted note block (exported as a shaded paragraph / Markdown quote). */
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "paragraph+",
  defining: true,
  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "callout", class: "callout" }), 0];
  },
  addCommands() {
    return { toggleCallout: () => ({ commands }) => commands.toggleWrap(this.name) };
  },
});

/** Per-block line height (paragraphs and headings). */
export const LineHeight = Extension.create({
  name: "lineHeight",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el) => (el as HTMLElement).style.lineHeight || null,
            renderHTML: (attrs) => (attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setLineHeight:
        (value) =>
        ({ commands }) => {
          const a = commands.updateAttributes("paragraph", { lineHeight: value });
          const b = commands.updateAttributes("heading", { lineHeight: value });
          return a || b;
        },
    };
  },
});

/** Font size on the textStyle mark. */
export const FontSize = Extension.create({
  name: "fontSize",
  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (el) => (el as HTMLElement).style.fontSize || null,
            renderHTML: (attrs) => (attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontSize:
        (value) =>
        ({ chain }) =>
          value ? chain().setMark("textStyle", { fontSize: value }).run() : chain().setMark("textStyle", { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});

/** Word-style alignment shortcuts (in addition to Tiptap's Ctrl+Shift+L/E/R/J). */
export const AlignShortcuts = Extension.create({
  name: "alignShortcuts",
  addKeyboardShortcuts() {
    return {
      "Mod-e": () => this.editor.commands.setTextAlign("center"),
      "Mod-j": () => this.editor.commands.setTextAlign("justify"),
      "Mod-l": () => this.editor.commands.setTextAlign("left"),
      "Mod-r": () => this.editor.commands.setTextAlign("right"),
      "Mod-k": () => {
        // Opens the link control (handled by the toolbar).
        this.editor.view.dom.dispatchEvent(new CustomEvent("wv-open-link", { bubbles: true }));
        return true;
      },
    };
  },
});

/**
 * Text copied from PDFs often has a hard line break at the end of every visual line. Lines inside
 * a paragraph are joined; blank lines, lists and indented (code) blocks are kept as they are.
 */
export function unwrapPastedText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split("\n");
      if (lines.length < 2) return block;
      if (lines.some((l) => /^\s*([-*•▪●]|\d+[.)])\s/.test(l) || /^(\t| {2,})/.test(l))) return block;
      return lines
        .map((l) => l.trim())
        .filter(Boolean)
        .join(" ");
    })
    .join("\n\n");
}
