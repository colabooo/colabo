import { getState } from "../editor/store";
import { fileName } from "../env";

export type ToolResult = { ok: true; text?: string; image?: string } | { ok: false; error: string };

export const ok = (text: string): ToolResult => ({ ok: true, text });
/** The open document as results name it: its file's name and its id. */
export const docName = (s = getState()) => `${s.filePath ? fileName(s.filePath) : "not saved yet"} [${s.documentId}]`;
export const err = (error: string): ToolResult => ({ ok: false, error });
