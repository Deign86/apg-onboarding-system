import { defineConfig } from 'vitest/config';

// The desktop app's in-page servers (src/desktop): the Express and multer stand-ins, requests answered in the page,
// and how a system saves to Keystone's Firebase. The screens themselves are walked in a browser (docs/DESKTOP.md).
export default defineConfig({
  test: { include: ['src/desktop/test/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});
