import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// APG Intern Systems, the desktop app (src-tauri): the chooser and APG Daily Progress, with their records in Keystone's
// Firebase (src/desktop/cloud.ts). Served on 5183 while developing (`npm run desktop`), built into dist-desktop, which
// the app bundles. It talks to no server of this repository.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  appType: 'mpa',
  cacheDir: 'node_modules/.vite-desktop',
  // Daily Progress's files under their own settings (tsconfig.progress.json), not Onboard's verbatimModuleSyntax, which
  // the dev server would otherwise read from tsconfig.json and refuse their type imports with.
  esbuild: { tsconfigRaw: readFileSync(new URL('./tsconfig.progress.json', import.meta.url), 'utf8') },
  // The app loads its files from itself, so every address is relative.
  base: './',
  server: {
    port: 5183,
    strictPort: true,
  },
  build: {
    outDir: 'dist-desktop',
    emptyOutDir: true,
    rollupOptions: { input: 'desktop.html' },
  },
});
