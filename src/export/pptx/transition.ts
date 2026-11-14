// Slide transition (ECMA-376 Part 1 §19.3.1.50 p:transition; p14:dur [MS-PPTX] §2.3.1, p159:morph
// [MS-PPTX] §2.6.1.1), wrapped in mc:AlternateContent as PowerPoint saves it: the extended choice carries
// the exact duration, the fallback only spd. PowerPoint-saved samples:
// https://github.com/office-kit/pptx/tree/main/test/fixtures/native/transitions (02-morph, 03-fade, 04-push, 05-wipe).
import { DEFAULT_FROM, type From, type Transition } from "../../core/model";
import { el } from "./xml";

// dir (ST_TransitionSideDirectionType) is the direction the slide travels: PowerPoint's default Push
// ("From Bottom") saves dir="u" and its default Wipe ("From Right") the schema default dir="l".
// LibreOffice imports a horizontal push mirrored (l → fromLeft): https://bugs.documentfoundation.org/show_bug.cgi?id=83637 (tdf#83637).
const DIR: Record<From, string> = { bottom: "u", top: "d", left: "r", right: "l" };

// Fallback speed: the nearest of fast 500 / med 750 / slow 1000 ms (PowerPoint saves 700 ms as med and
// 1000 ms as slow).
const spd = (ms: number) => (ms <= 625 ? "fast" : ms <= 875 ? "med" : "slow");

export function transitionXml(t: Transition): string {
  if (t.effect === "none") return "";
  const dur = Math.round(t.duration);
  const tr = (s: string, child: string, p14?: boolean) => el("p:transition", { spd: s, "p14:dur": p14 ? dur : undefined }, [child]);
  const alt = (requires: string, choice: string, fallback: string) =>
    el("mc:AlternateContent", {}, [el("mc:Choice", { Requires: requires }, [choice]), el("mc:Fallback", {}, [fallback])]);
  if (t.effect === "morph")
    return alt("p159", tr("slow", el("p159:morph", { option: "byObject" }), true), tr(spd(dur), el("p:fade")));
  const child =
    t.effect === "fade" ? el("p:fade") : el(`p:${t.effect}`, { dir: DIR[t.from ?? DEFAULT_FROM.transition[t.effect]] });
  return alt("p14", tr(spd(dur), child, true), tr(spd(dur), child));
}
