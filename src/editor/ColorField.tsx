import { useEffect, useRef } from "react";
import { resolveColor, type Theme } from "../core/model";
import { Field } from "./Field";
import { MIXED, mixed } from "./mixed";

/** #rgb(a) / #rrggbb(aa) → [#rrggbb, "aa" or ""]. */
function split(hex: string): [string, string] {
  const h = /^#[0-9a-f]+$/i.test(hex) ? hex.slice(1) : "000000";
  const full = h.length <= 4 ? [...h].map((c) => c + c).join("") : h;
  return [`#${full.slice(0, 6)}`, full.slice(6, 8)];
}

/** Colour as a theme token or #hex: swatch (native picker), hex/token text and token list.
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
  const picker = useRef<HTMLInputElement>(null);
  // "change", not React's onChange ("input"): one commit when a colour is picked, not one per pointer move.
  // The picked colour keeps the old alpha, so a translucent shadow stays translucent.
  useEffect(() => {
    const i = picker.current!;
    const pick = () => apply(i.value + alpha);
    i.addEventListener("change", pick);
    return () => i.removeEventListener("change", pick);
  });
  useEffect(() => void (picker.current!.value = rgb), [rgb]);
  const tokens = Object.keys(theme.colors);
  return (
    <div className="field color-field">
      {label && <span>{label}</span>}
      <label className="swatch" style={{ background: resolved || "transparent" }}>
        <input ref={picker} type="color" aria-label={`${name} picker`} />
      </label>
      <Field label="" aria={name} value={value} placeholder={m === MIXED ? "Mixed" : undefined} apply={apply} />
      <select aria-label={`${name} token`} value={tokens.includes(value) ? value : ""} onChange={(e) => e.currentTarget.value && apply(e.currentTarget.value)}>
        <option value="" />
        {tokens.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
}
