/** `base` if no element on the slide has it, else stem-2, stem-3, … (stem = base without a trailing -N).
 * Copies on another slide keep their name, so they pair up for morph. */
export function uniqueName(slide: { elements: { name: string }[] }, base: string): string {
  const taken = new Set(slide.elements.map((e) => e.name));
  if (!taken.has(base)) return base;
  const stem = base.replace(/-\d+$/, "");
  let n = 2;
  while (taken.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}
