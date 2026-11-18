import { undoRedoKey } from "../env";
import { t, tokenName } from "../i18n";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { resolveColor, type Theme } from "../core/model";
import { Field } from "./Field";
import { MIXED, mixed } from "./mixed";

/** #rgb(a) / #rrggbb(aa) → [#rrggbb, "aa" or ""]. */
function split(hex: string): [string, string] {
  const h = /^#[0-9a-f]+$/i.test(hex) ? hex.slice(1) : "000000";
  const full = h.length <= 4 ? [...h].map((c) => c + c).join("") : h;
  return [`#${full.slice(0, 6)}`, full.slice(6, 8)];
}

/** What the closed button says: token name, #RRGGBB (· alpha %), Mixed or None. */
function shown(m: string | typeof MIXED | undefined) {
  if (m === MIXED) return t("mixed");
  if (!m) return t("none");
  if (!m.startsWith("#")) return tokenName(m);
  const [rgb, a] = split(m);
  return a ? `${rgb.toUpperCase()} · ${Math.round((parseInt(a, 16) / 255) * 100)}%` : rgb.toUpperCase();
}

/** Colour as a theme token or #hex: a swatch button that opens theme colours, a hex field, the native picker and remove.
 * `apply("")` means "remove"; the caller refuses it where a colour is required. */
export function ColorField({ label = "", name, values, theme, apply }: {
  label?: string;
  name: string; // accessible name
  values: (string | undefined)[];
  theme: Theme;
  apply: (v: string) => boolean;
}) {
  const m = mixed(values);
  const value = m === MIXED || m === undefined ? "" : m;
  const resolved = value && resolveColor(theme, value);
  const [rgb, alpha] = split(resolved || "#000000");
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const close = () => { setOpen(false); button.current?.focus(); };

  useLayoutEffect(() => {
    if (!open) return;
    // Span the inspector's content box whatever column the field sits in (chart series headers are narrow).
    const box = wrap.current!.closest<HTMLElement>(".inspector");
    if (box) {
      const s = getComputedStyle(box), pl = parseFloat(s.paddingLeft) || 0, pr = parseFloat(s.paddingRight) || 0;
      const left = box.getBoundingClientRect().left + box.clientLeft + pl - wrap.current!.getBoundingClientRect().left;
      Object.assign(pop.current!.style, { left: `${left}px`, right: "auto", width: `${box.clientWidth - pl - pr}px` });
    }
    pop.current!.scrollIntoView?.({ block: "nearest" });
    const list = pop.current!.querySelectorAll<HTMLButtonElement>('[role="option"]');
    ([...list].find((o) => o.getAttribute("aria-selected") === "true") ?? list[0])?.focus();
    const outside = (e: PointerEvent) => wrap.current?.contains(e.target as Node) || close();
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  // "change", not React's onChange ("input"): one commit when a colour is picked, not one per pointer move.
  // The picked colour keeps the old alpha, so a translucent shadow stays translucent.
  useEffect(() => {
    const i = picker.current;
    if (!i) return;
    i.value = rgb;
    const pick = () => apply(i.value + alpha);
    i.addEventListener("change", pick);
    return () => i.removeEventListener("change", pick);
  });

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    // Keys typed here are the popover's (arrows, Enter, Delete…): App's shortcuts must not nudge or delete the selection.
    if (e.key !== "Tab" && !undoRedoKey(e)) e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = [...pop.current!.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    e.preventDefault();
    list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length].focus();
  };

  return (
    <div ref={wrap} className="field color-field">
      {label && <span>{label}</span>}
      <button ref={button} className="color-trigger" aria-label={name} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <i className="swatch" style={{ background: resolved || "transparent" }} />
        <span>{shown(m)}</span>
      </button>
      {open && (
        <div
          ref={pop} className="color-pop" role="dialog" aria-label={name} onKeyDown={keys}
          // A press on the popover's padding would blur to body and close it via focusout.
          onMouseDown={(e) => (e.target as Element).closest("button, input, label") || e.preventDefault()}
          onBlur={(e) => {
            const next = e.relatedTarget as Node | null;
            if (!next) close(); // e.g. Esc in the hex field blurred it to body
            else if (!wrap.current!.contains(next)) setOpen(false); // tabbed out: leave focus where it went
          }}
        >
          <div role="listbox" aria-label={name}>
            {Object.entries(theme.colors).map(([token, hex], i, all) => (
              <button key={token} role="option" aria-selected={token === value} tabIndex={token === value || (i === 0 && !all.some(([k]) => k === value)) ? 0 : -1} onClick={() => { apply(token); close(); }}>
                <span className="check" aria-hidden="true">{token === value ? "✓" : ""}</span>
                <i className="swatch" style={{ background: hex }} />
                {tokenName(token)}
              </button>
            ))}
          </div>
          <div className="color-pop-row">
            <label className="swatch" style={{ background: resolved || "transparent" }}>
              <input ref={picker} type="color" aria-label={t("colorPicker", { name })} />
            </label>
            <Field label="" aria={t("colorHex", { name })} value={resolved || ""} placeholder={m === MIXED ? t("mixed") : undefined} apply={apply} />
          </div>
          <button className="color-remove" onClick={() => apply("") && close()}>{t("removeColor")}</button>
        </div>
      )}
    </div>
  );
}
