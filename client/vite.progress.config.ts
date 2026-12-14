import { readFileSync } from 'node:fs';
import { type Plugin, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// APG Daily Progress's screens: served on 5182 while developing (Onboard's on 5180, Certify's on 5181), built into
// dist-progress. Its screens keep their own Tailwind styles, which only this entry loads.
const apiPort = Number(process.env.APG_PROGRESS_PORT ?? 4330);

/** Every page address opens progress.html (the app routes inside the page), like Onboard's index.html. */
function progressPages(): Plugin {
  return {
    name: 'apg-progress-pages',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const pathname = (req.url ?? '/').split('?')[0];
        const isPage =
          req.method === 'GET' &&
          (req.headers.accept ?? '').includes('text/html') &&
          !pathname.startsWith('/api') &&
          !pathname.startsWith('/@') &&
          !pathname.includes('.');
        if (isPage) req.url = '/progress.html';
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), progressPages()],
  appType: 'mpa',
  // Its own pre-bundle folder, so the two dev servers never rebuild the same one at once.
  cacheDir: 'node_modules/.vite-progress',
  // Daily Progress's files under their own settings (tsconfig.progress.json), not Onboard's verbatimModuleSyntax, which
  // the dev server would otherwise read from tsconfig.json and refuse their type imports with.
  esbuild: { tsconfigRaw: readFileSync(new URL('./tsconfig.progress.json', import.meta.url), 'utf8') },
  server: {
    port: 5182,
    strictPort: true,
    host: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist-progress',
    emptyOutDir: true,
    rollupOptions: { input: 'progress.html' },
  },
});
