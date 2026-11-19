import { useEffect, useRef } from "react";
import type { Paragraph, Theme } from "../core/model";
import { LINE_HEIGHT, RUN_SIZE } from "../core/textLayout";
import { toDom } from "../render/paragraphDom";
import { notePendingEdit, registerPendingEdit } from "./pending-edit";
import { fromDom } from "./richtext";

// Runs stay spans (not plaintext-only) so Cmd+B/I/U can style a range; richtext.ts maps DOM <-> paragraphs.
export function Editable({ id, ps, theme, onCommit, defaultSize = RUN_SIZE, onTab, canCommit }: { id: string; ps: Paragraph[]; theme: Theme; onCommit?: (id: string, paragraphs: Paragraph[]) => void; defaultSize?: number; onTab?: (back: boolean) => void; canCommit?: () => boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onCommit);
  latest.current = onCommit;
  const finish = useRef(() => {});
  useEffect(() => {
    const el = ref.current!;
    el.replaceChildren(toDom(ps.length ? ps : [{ runs: [{ text: "" }] }], theme, defaultSize));
    const initial = JSON.stringify(fromDom(el));
    let done = false;
    // Once only: blur, Esc, or unmount (slide switch, AI follow) without a blur, whichever comes first.
    finish.current = () => {
      if (done) return;
      done = true;
      // Capture document ownership at mount: a replacement render must not authorize an old editor.
      if (canCommit && !canCommit()) return;
      const next = fromDom(el);
      latest.current?.(id, JSON.stringify(next) === initial ? ps : next);
    };
    // Crash recovery reads the uncommitted text; nothing is committed until the edit ends.
    const unregister = registerPendingEdit(() => {
      if (done || (canCommit && !canCommit())) return null;
      const next = fromDom(el);
      return JSON.stringify(next) === initial ? null : { id, paragraphs: next };
    });
    el.focus();
    getSelection()?.selectAllChildren(el);
    return () => { finish.current(); unregister(); };
  }, []);
  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      style={{ outline: "none", minHeight: `${LINE_HEIGHT}em`, fontSize: defaultSize }}
      onPointerDown={(e) => e.stopPropagation()}
      onInput={notePendingEdit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Tab" && onTab) { e.preventDefault(); finish.current(); onTab(e.shiftKey); return; }
        if (e.key === "Escape") e.currentTarget.blur();
        const cmd = { b: "bold", i: "italic", u: "underline" }[e.key.toLowerCase()];
        if (cmd && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          document.execCommand(cmd);
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
          if (i) document.execCommand("insertParagraph");
          if (line) document.execCommand("insertText", false, line);
        });
      }}
      onBlur={() => finish.current()}
    />
  );
}
