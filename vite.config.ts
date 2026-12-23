import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // Generated HTML must not reload the editor and discard its in-memory deck.
    watch: { ignored: ["**/.superpowers/export-check/**", "**/graphify-out/**", "**/src-tauri/target/**", "**/src-tauri/gen/**"] },
  },
  // Vitest blanks CSS by default; theme.test.ts reads app.css?raw to check the tokens. The catalogue sweeps take
  // several seconds each under a full parallel run, past the 5 s default.
  test: { include: ["src/**/*.test.ts"], testTimeout: 30_000, setupFiles: ["src/test-setup.ts"], css: { include: [/app\.css/] } },
});
