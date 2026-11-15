import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { writeBytes } from "./fileio";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
it("sends raw bytes with a header that preserves Unicode and special path characters", async () => {
  const path = '/tmp/한글 😀 "100%".colabo', bytes = new Uint8Array([0, 255, 42]);
  await writeBytes(path, bytes);
  const [command, body, options] = vi.mocked(invoke).mock.calls[0];
  expect(command).toBe("write_file");
  expect(body).toBe(bytes);
  const header = new Headers(options!.headers).get("x-colabo-path")!;
  expect(header).toMatch(/^[\x20-\x7e]+$/);
  expect(JSON.parse(header)).toBe(path);
});
