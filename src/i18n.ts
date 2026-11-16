// UI copy in English and Korean. Agent-facing text (MCP errors, lint) stays English and is not here.
export const en = {
  checkingRecovery: "Checking unsaved changes…",
  recoveryFailed: "Could not resolve recovery: {error}",
  retry: "Retry",
  slideOf: "Slide {n} of {total}",
};
export const ko: Record<keyof typeof en, string> = {
  checkingRecovery: "저장하지 않은 변경을 확인하는 중…",
  recoveryFailed: "복구 상태를 확인하지 못했어요: {error}",
  retry: "다시 시도",
  slideOf: "슬라이드 {n} / {total}",
};
export type Key = keyof typeof en;

export const pickLang = (locale: string | undefined): "ko" | "en" => (locale?.toLowerCase().startsWith("ko") ? "ko" : "en");
export let lang: "ko" | "en" = pickLang(typeof navigator === "undefined" ? undefined : navigator.language);
export function setLang(l: "ko" | "en") { lang = l; }

export function t(key: Key, vars?: Record<string, string | number>): string {
  const s = (lang === "ko" ? ko : en)[key];
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
