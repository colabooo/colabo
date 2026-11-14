/** `base` if no element on the slide has it, else stem-2, stem-3, … Copies on another slide keep their name,
 * so they pair up for morph. stem drops a trailing -N only when that family is in use (title, title-2 → title-3),
 * so a number that belongs to the name stays (plan-2024 → plan-2024-2). */
export function uniqueName(slide: { elements: { name: string }[] }, base: string): string {
  const taken = new Set(slide.elements.map((e) => e.name));
  if (!taken.has(base)) return base;
  const bare = base.replace(/-\d+$/, "");
  const family = [...taken].some((n) => n !== base && (n === bare || n.replace(/-\d+$/, "") === bare));
  const stem = family ? bare : base;
  let n = 2;
  while (taken.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}
