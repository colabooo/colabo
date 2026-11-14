// Presenter navigation as a pure reducer. `counts[i]` = click steps of slide i (stepCount).
// `done` = last finished step (-1 = before step 0); `end` = the end screen after the last slide.
export type Nav = { slide: number; done: number; end: boolean };
export type Effect =
  | { kind: "none" } // nothing changes
  | { kind: "finish" } // jump the running animation to its end state
  | { kind: "exit" } // leave the presenter
  | { kind: "render" } // show `nav` as is (end screen)
  | { kind: "jump" } // show `nav` instantly, no animation
  | { kind: "step"; step: number } // play this step of the current slide; `done` is set when it finishes
  | { kind: "transition"; from: number }; // transition in from slide `from`, then play step 0
export type Result = { nav: Nav; effect: Effect };

const jump = (slide: number, done: number): Result => ({ nav: { slide, done, end: false }, effect: { kind: "jump" } });

export function next(nav: Nav, counts: number[], playing: boolean): Result {
  if (playing) return { nav, effect: { kind: "finish" } };
  if (nav.end) return { nav, effect: { kind: "exit" } };
  if (nav.done < counts[nav.slide]) return { nav, effect: { kind: "step", step: nav.done + 1 } };
  if (nav.slide + 1 === counts.length) return { nav: { ...nav, end: true }, effect: { kind: "render" } };
  return { nav: { slide: nav.slide + 1, done: -1, end: false }, effect: { kind: "transition", from: nav.slide } };
}

export function prev(nav: Nav, counts: number[], playing: boolean): Result {
  if (nav.end) return jump(nav.slide, counts[nav.slide]);
  if (playing && nav.done >= 0) return jump(nav.slide, nav.done);
  if (nav.done > 0) return jump(nav.slide, nav.done - 1);
  if (nav.slide > 0) return jump(nav.slide - 1, counts[nav.slide - 1]);
  return { nav, effect: { kind: "none" } };
}

export const home = (counts: number[]): Result => jump(0, counts[0]);
export const endKey = (counts: number[]): Result => jump(counts.length - 1, counts.at(-1)!);
