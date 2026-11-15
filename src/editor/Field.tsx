import { useLayoutEffect, useRef, type ReactNode } from "react";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Uncontrolled input that commits on blur/Enter; `apply` returns false to reset the shown value.
 * An outside change (the AI) shows at once unless the user has typed into the field; then their text
 * stays until they leave it. `step`: ↑/↓ apply "+1"/"+-1" (Shift: 10). */
export function Field({ label, value, apply, swatch, placeholder, step, aria }: {
  label: ReactNode;
  value: string;
  apply: (v: string) => boolean;
  swatch?: string;
  placeholder?: string;
  step?: boolean;
  aria?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const shown = useRef(value); // what the field showed before any typing
  useLayoutEffect(() => {
    const i = ref.current!;
    if (document.activeElement !== i || i.value === shown.current) i.value = value;
    shown.current = value;
  }, [value]);
  return (
    <label className="field">
      {label !== "" && <span>{label}</span>}
      {swatch && <i className="swatch" style={{ background: swatch }} />}
      <input
        ref={ref}
        defaultValue={value}
        placeholder={placeholder}
        aria-label={aria}
        onKeyDown={(e) => {
          const i = e.currentTarget;
          if (e.key === "Enter") i.blur();
          if (!step || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          i.value = shown.current;
          apply(`+${(e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)}`);
        }}
        onBlur={(e) => {
          const i = e.currentTarget;
          const v = i.value.trim();
          if (v !== value) apply(v);
          // The commit's new value (if any) arrives in the next render's layout effect.
          i.value = value;
        }}
      />
    </label>
  );
}

/** `value` "" shows `placeholder` (e.g. Mixed) until a choice is made. */
export function Select<T extends string>({ label, name, value, options, onChange, placeholder }: {
  label: string;
  name?: string; // accessible name when the label is a symbol
  value: T | "";
  options: readonly T[] | Record<T, string>;
  onChange: (v: T) => void;
  placeholder?: string;
}) {
  const entries: [T, string][] = Array.isArray(options) ? options.map((o: T) => [o, cap(o)]) : (Object.entries(options) as [T, string][]);
  return (
    <label className="field">
      <span>{label}</span>
      <select aria-label={name} value={value} onChange={(e) => onChange(e.currentTarget.value as T)}>
        {value === "" && (
          <option value="" disabled hidden>
            {placeholder}
          </option>
        )}
        {entries.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
