import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Plugin, type Rollup, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// APG Intern Systems, the desktop app (src-tauri): the chooser, APG Daily Progress, APG Onboard and APG Certify, with
// their records in Keystone's Firebase (src/desktop/cloud.ts). Served on 5183 while developing (`npm run desktop`),
// built into dist-desktop, which the app bundles. It talks to no server of this repository: Onboard's and Certify's
// servers run in the page (src/desktop/server), so their code is built in here with these modules in place of the
// ones that need a computer's disk, network or Node itself.

// fileURLToPath, not URL.pathname: on Windows the pathname is /D:/..., and every path made from it is wrong there.
const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = (file: string) => path.join(here, 'src/desktop', file);
const repo = (file: string) => path.join(here, '..', file);

/** A server module (by its path in the repository) and what the desktop app uses instead. */
const REPLACED: Record<string, string> = {
  [repo('server/src/db/index.ts')]: desktop('server/onboard-db.ts'),
  [repo('server/src/storage.ts')]: desktop('onboard/storage.ts'),
  [repo('server/src/backup.ts')]: desktop('onboard/backup.ts'),
  [repo('certify/src/db/index.ts')]: desktop('server/certify-db.ts'),
  [repo('certify/src/storage.ts')]: desktop('certify/storage.ts'),
  [repo('certify/src/backup.ts')]: desktop('certify/backup.ts'),
};

const NODE: Record<string, string> = {
  crypto: desktop('node/crypto.ts'),
  zlib: desktop('node/zlib.ts'),
  os: desktop('node/os.ts'),
  fs: desktop('node/fs.ts'),
  url: desktop('node/url.ts'),
  util: desktop('node/util.ts'),
  stream: desktop('node/stream.ts'),
  'stream/promises': desktop('node/stream.ts'),
  'stream/web': desktop('node/stream.ts'),
  path: 'path-browserify',
  buffer: 'buffer/',
};

function serversInThePage(): Plugin {
  return {
    name: 'servers-in-the-page',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const bare = source.startsWith('node:') ? source.slice(5) : source;
      if (NODE[bare]) return this.resolve(NODE[bare], importer, { ...options, skipSelf: true });
      if (source === 'express') return desktop('server/express.ts');
      if (source === 'multer') return desktop('server/multer.ts');
      if (source === 'express-rate-limit' || source === 'helmet') return desktop('node/passthrough.ts');
      if (!importer || !source.startsWith('.')) return null;
      const resolved = path.resolve(path.dirname(importer), source);
      return REPLACED[resolved] ?? REPLACED[`${resolved}.ts`] ?? null;
    },
  };
}

/** Every page address opens the desktop page, as Tauri does: it answers index.html for any address it does not have. */
function onePage(): Plugin {
  return {
    name: 'one-page',
    // After Vite has written the page into the bundle.
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const accept = req.headers.accept ?? '';
        if (req.method === 'GET' && accept.includes('text/html') && !req.url?.startsWith('/@')) req.url = '/desktop.html';
        next();
      });
    },
    generateBundle(_options, bundle) {
      const page = bundle['desktop.html'];
      if (page) {
        page.fileName = 'index.html';
      }
    },
  };
}

/**
 * The loading screen's rules (src/splash.css) written into the page's <head> where it says <!-- splash.css -->, so the
 * first paint already shows the screen that desktop.html holds in #root, before any code or stylesheet has loaded.
 * The theme's colours (src/theme.css) go first, in place of splash.css's @import, which a <style> could not follow.
 */
function splashInThePage(): Plugin {
  const theme = path.join(here, 'src/theme.css');
  const splash = path.join(here, 'src/splash.css');
  return {
    name: 'splash-in-the-page',
    transformIndexHtml(html) {
      const rules = readFileSync(theme, 'utf8') + readFileSync(splash, 'utf8').replace(/^@import [^;]+;\s*/m, '');
      return html.replace('<!-- splash.css -->', () => `<style>${rules}</style>`);
    },
  };
}

/** The file each system's screens start from, for the page they share inside Keystone (src/desktop/stage.tsx). */
const SYSTEM_FILES = { onboard: desktop('onboard/main.tsx'), progress: desktop('progress.tsx'), certify: desktop('certify/main.tsx') };

/**
 * Writes into the page which stylesheets each system uses, where it says <!-- system-styles -->: the ones its own code
 * brings, and what that code loads later. The page keeps only the open system's on.
 */
function systemStyles(): Plugin {
  return {
    name: 'system-styles',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const page = bundle['index.html'] ?? bundle['desktop.html'];
      if (page?.type !== 'asset') throw new Error('The page was not built.');
      const chunks = Object.values(bundle).filter((it): it is Rollup.OutputChunk => it.type === 'chunk');
      const base = insideKeystone ? '/interns/' : '/';
      const holding = (file: string) => chunks.find((chunk) => Object.keys(chunk.modules).some((id) => path.resolve(id) === path.resolve(file)));
      const starts = Object.values(SYSTEM_FILES).map(holding);
      // The page itself opens every system: its styles are nobody's, and what it opens is not one system's.
      const shared = [...chunks.filter((chunk) => chunk.isEntry), holding(desktop('stage.tsx'))];
      const styles = Object.fromEntries(
        Object.entries(SYSTEM_FILES).map(([key, file]) => {
          const start = holding(file);
          if (!start) throw new Error(`${file} is not in the build.`);
          const seen = new Set<string>();
          const found = new Set<string>();
          const visit = (name: string) => {
            const chunk = bundle[name];
            if (seen.has(name) || chunk?.type !== 'chunk') return;
            if (shared.includes(chunk) || (chunk !== start && starts.includes(chunk))) return;
            seen.add(name);
            for (const css of chunk.viteMetadata?.importedCss ?? []) found.add(base + css);
            for (const next of [...chunk.imports, ...chunk.dynamicImports]) visit(next);
          };
          visit(start.fileName);
          return [key, [...found]];
        }),
      );
      page.source = String(page.source).replace('<!-- system-styles -->', () => `<script type="application/json" id="system-styles">${JSON.stringify(styles)}</script>`);
    },
  };
}

const insideKeystone = process.env.VITE_INSIDE_KEYSTONE === '1';

export default defineConfig({
  plugins: [serversInThePage(), onePage(), splashInThePage(), systemStyles(), react(), tailwindcss()],
  appType: 'mpa',
  cacheDir: 'node_modules/.vite-desktop',
  // Daily Progress's files under their own settings (tsconfig.progress.json), not Onboard's verbatimModuleSyntax, which
  // the dev server would otherwise read from tsconfig.json and refuse their type imports with.
  esbuild: { tsconfigRaw: readFileSync(new URL('./tsconfig.progress.json', import.meta.url), 'utf8') },
  // Pages open at deep addresses (/onboard/interns/3), so the app's own files are addressed from the root, or from
  // /interns when they are built to open inside Keystone.
  base: insideKeystone ? '/interns/' : '/',
  define: { 'process.env': '{}' },
  server: {
    port: 5183,
    strictPort: true,
    fs: { allow: [repo('')] },
  },
  build: {
    outDir: insideKeystone ? 'dist-keystone' : 'dist-desktop',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: 'desktop.html' },
  },
});
