import { SlideView } from "../render/SlideView";
import { commit, getState, setSlide, useStore } from "./store";

function addSlide() {
  const i = getState().slide + 1;
  if (commit([{ op: "addSlide", index: i }]).ok) setSlide(i);
}

export function SlideList() {
  const deck = useStore((s) => s.deck);
  const current = useStore((s) => s.slide);
  return (
    <div className="slides">
      {deck.slides.map((s, i) => (
        <div key={s.id} className={`thumb${i === current ? " current" : ""}`} onClick={() => setSlide(i)}>
          <span>{i + 1}</span>
          <SlideView slide={s} theme={deck.theme} scale={0.14} />
        </div>
      ))}
      <button className="add-slide" onClick={addSlide} title="Add slide">+</button>
    </div>
  );
}
