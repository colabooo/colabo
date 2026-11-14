// The app tsconfig has no @types/node; golden.test.ts runs under Node in vitest and needs just these.
// An ambient module declaration merges with @types/node's if that is ever added.
declare module "node:fs" {
  export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined;
  export function writeFileSync(path: string, data: string | Uint8Array): void;
}
