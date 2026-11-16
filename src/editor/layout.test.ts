import { expect, it } from "vitest";
import css from "./app.css?raw";
import conf from "../../src-tauri/tauri.conf.json";

it("keeps a 44px top row in the narrow layout", () => {
  const narrow = css.slice(css.indexOf("@media (max-width: 900px)"));
  const app = narrow.match(/\.app \{ grid-template:[^}]*\}/)![0];
  expect(app).toContain('"top top" 44px');
  expect(app).not.toMatch(/"top top" 80px/);
});

it("gives the main window a minimum size", () => {
  expect(conf.app.windows[0]).toMatchObject({ minWidth: 760, minHeight: 560 });
});
