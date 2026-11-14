import type { KeyboardEvent } from "react";

const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && e.currentTarget.blur();

// Uncontrolled input that commits on blur/Enter; `apply` returns false to reset the shown value.
export function Field({ label, value, apply, swatch }: { label: string; value: string; apply: (v: string) => boolean; swatch?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {swatch && <i className="swatch" style={{ background: swatch }} />}
      <input
        key={value}
        defaultValue={value}
        onKeyDown={blurOnEnter}
        onBlur={(e) => {
          const v = e.currentTarget.value.trim();
          if (v !== value && !apply(v)) e.currentTarget.value = value;
        }}
      />
    </label>
  );
}
