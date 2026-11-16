export type ThemePref = "system" | "light" | "dark";
const KEY = "colabo.theme";
const media = () => (typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null);

// Set to "system" for this session when the preference can't be persisted (spec: failure means system).
let unsaved: ThemePref | null = null;

export function getThemePref(): ThemePref {
  if (unsaved) return unsaved;
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function apply() {
  const pref = getThemePref();
  const dark = pref === "dark" || (pref === "system" && !!media()?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function setThemePref(p: ThemePref) {
  try {
    if (p === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
    unsaved = null;
  } catch {
    unsaved = "system";
  }
  apply();
}

/** Sets data-theme now and keeps following the OS while the preference is "system". */
export function initTheme(): () => void {
  apply();
  const m = media();
  m?.addEventListener("change", apply);
  return () => m?.removeEventListener("change", apply);
}
