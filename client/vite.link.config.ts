import { type Plugin, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The intern link page (src/link): Onboard's submit screens for an intern's phone, on Keystone's Firebase Hosting
// (firebase.json at the repo's root). Served on 5184 while developing; built into dist-link as index.html, which
// Hosting answers for every address (/submit/<token>).

/** Every page address opens link.html while developing, as Hosting's rewrite does. */
function onePage(): Plugin {
  return {
    name: 'intern-link-page',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const pathname = (req.url ?? '/').split('?')[0];
        if (req.method === 'GET' && (req.headers.accept ?? '').includes('text/html') && !pathname.startsWith('/@') && !pathname.includes('.')) {
          req.url = '/link.html';
        }
        next();
      });
    },
    generateBundle(_options, bundle) {
      const page = bundle['link.html'];
      if (page) {
        page.fileName = 'index.html';
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), onePage()],
  appType: 'mpa',
  cacheDir: 'node_modules/.vite-link',
  base: '/',
  server: { port: 5184, strictPort: true },
  build: {
    outDir: 'dist-link',
    emptyOutDir: true,
    rollupOptions: { input: 'link.html' },
  },
});
