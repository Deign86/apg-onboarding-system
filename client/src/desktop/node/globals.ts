// What the servers' code expects of Node before it runs in the page (vite.desktop.config.ts): Buffer and process.
import { Buffer } from './buffer.ts';

// SAFETY: in the page neither exists before this runs; the servers read only Buffer and process.env.
const scope = globalThis as unknown as { Buffer?: typeof Buffer; process?: { env: Record<string, string | undefined> } };
scope.Buffer ??= Buffer;
scope.process ??= { env: {} };
