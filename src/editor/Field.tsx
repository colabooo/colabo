import { registerVirtualTarget } from "../ai/pointer";
import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Uncontrolled input that commits on blur/Enter; `apply` returns false to reset the shown value.
 * An outside change (the AI) shows at once unless the user has typed into the field; then their text
 * stays until they leave it. `step`: ↑/↓ apply "+1"/"+-1" (Shift: 10). `num`: the label sits inside
 * one grey box with the input (Figma's number field) and is passed through as is, not wrapped. */
export function Field({ label, value, apply, swatch, placeholder, step, aria, num }: {
  label: ReactNode;
  value: string;
  apply: (v: string) => boolean;
  swatch?: string;
  placeholder?: string;
  step?: boolean;
  aria?: string;
  num?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const action = useRef(apply);
  action.current = apply;
  const shown = useRef(value); // what the field showed before any typing
  useLayoutEffect(() => {
    const i = ref.current!;
    if (document.activeElement !== i || i.value === shown.current) i.value = value;
    shown.current = value;
  }, [value]);
  useLayoutEffect(() => registerVirtualTarget(ref.current!, {
    click: () => {
      const node = ref.current!;
      const binding = () => `${node.getAttribute("aria-label") ?? ""}:${node.closest("label")?.textContent ?? ""}`;
      const identity = binding();
      return {
        node, valid: () => ref.current === node && binding() === identity && !node.disabled && !node.readOnly,
        read: () => node.value,
        replace: (text, start, end) => {
          const next = node.value.slice(0, start) + text + node.value.slice(end);
          if (next === shown.current) return true;
          if (!action.current(next.trim())) return false;
          node.value = next;
          return true;
        },
      };
    },
  }), [apply, value]);
  return (
    <label className={num ? "field num" : "field"}>
      {num ? label : label !== "" && <span>{label}</span>}
      {swatch && <i className="swatch" style={{ background: swatch }} />}
      <input
        ref={ref}
        defaultValue={value}
        placeholder={placeholder}
        aria-label={aria}
        onKeyDown={(e) => {
          const i = e.currentTarget;
          if (e.key === "Escape") {
            e.preventDefault(); e.stopPropagation();
            i.value = value; i.blur(); return;
          }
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

/** Options with display names for model values: `named(["fade"], (v) => t(`effect.${v}`))`. */
export const named = <T extends string>(values: readonly T[], name: (v: T) => string) =>
  Object.fromEntries(values.map((v) => [v, name(v)])) as Record<T, string>;

/** `value` "" shows `placeholder` (e.g. Mixed) until a choice is made. `groups` lists the options under headings
 * (optgroups) instead of `options`. */
export function Select<T extends string>({ label, name, value, options, groups, onChange, placeholder, wide }: {
  label: string;
  name?: string; // accessible name when the label is a symbol
  value: T | "";
  options?: Record<T, string>; // value → display name; see named()
  groups?: [string, Record<T, string>][];
  onChange: (v: T) => void;
  placeholder?: string;
  wide?: boolean; // spans both columns of a .grid2
}) {
  const entries = Object.entries(options ?? {}) as [T, string][];
  const option = ([v, text]: [T, string]) => <option key={v} value={v}>{text}</option>;
  return (
    <label className={wide ? "field wide" : "field"}>
      <span>{label}</span>
      <select aria-label={name} value={value} onChange={(e) => onChange(e.currentTarget.value as T)}>
        {value === "" && (
          <option value="" disabled hidden>
            {placeholder}
          </option>
        )}
        {entries.map(option)}
        {groups?.map(([heading, opts]) => <optgroup key={heading} label={heading}>{(Object.entries(opts) as [T, string][]).map(option)}</optgroup>)}
      </select>
    </label>
  );
}
