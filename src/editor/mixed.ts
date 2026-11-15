// Multi-select field values and the number-field expression language.

export const MIXED: unique symbol = Symbol("mixed");

/** The value every item shares, or MIXED when they differ. */
export function mixed<T>(xs: readonly T[]): T | typeof MIXED | undefined {
  return xs.every((x) => x === xs[0]) ? xs[0] : MIXED;
}

/** A number field entry: `+10`, `*2`, `/2` (also `+-5`) apply to `cur`; anything else is an absolute
 * value with + - * / and parentheses (`-5`, `(640-20)/2`). Null when it is not a finite number. */
export function evalExpr(input: string, cur: number): number | null {
  const s = input.trim();
  const tokens: (string | number)[] = s.match(/\d+(?:\.\d*)?|\.\d+|[-+*/()]|\S/g) ?? [];
  if (/^[+*/]/.test(s)) tokens.unshift(cur);
  let i = 0;
  const bad = () => {
    throw new Error();
  };
  const atom = (): number => {
    const t = tokens[i++];
    if (t === "-") return -atom();
    if (t === "(") {
      const v = sum();
      if (tokens[i++] !== ")") bad();
      return v;
    }
    if (typeof t === "number") return t;
    return t !== undefined && /^[\d.]/.test(t) ? Number(t) : bad();
  };
  const product = () => {
    let v = atom();
    while (tokens[i] === "*" || tokens[i] === "/") v = tokens[i++] === "*" ? v * atom() : v / atom();
    return v;
  };
  const sum = () => {
    let v = product();
    while (tokens[i] === "+" || tokens[i] === "-") v = tokens[i++] === "+" ? v + product() : v - product();
    return v;
  };
  try {
    const v = sum();
    return i === tokens.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}
