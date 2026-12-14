import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The repository root (progress/src → ../..). */
export const ROOT_DIR = path.resolve(here, '..', '..');

export interface ProgressConfig {
  port: number;
  host: string;
  /** Holds records.json, the Daily Progress Report's records. Back this folder up. */
  dataDir: string;
  /** Built screens (client/dist-progress), served in production. */
  clientDir: string;
  /** Where APG Onboard's server answers, from this computer (the roster and HR sign-in go there). */
  onboardUrl: string;
  /** The app key Onboard expects on the bridge. Read when first needed, since Onboard makes it on its first start. */
  bridgeKey: () => string;
  secureCookies: boolean;
}

/** The app key: APG_BRIDGE_KEY when set, otherwise the file Onboard keeps it in (as Certify reads it). */
function bridgeKeyReader(env: NodeJS.ProcessEnv): () => string {
  let cached = env.APG_BRIDGE_KEY?.trim() ?? '';
  const file = path.resolve(env.APG_BRIDGE_KEY_FILE ?? path.join(ROOT_DIR, 'data', 'bridge.key'));
  return () => {
    if (cached) return cached;
    try {
      cached = fs.readFileSync(file, 'utf8').trim();
    } catch {
      cached = '';
    }
    return cached;
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ProgressConfig {
  return {
    port: Number(env.APG_PROGRESS_PORT ?? 4330),
    host: env.APG_PROGRESS_HOST ?? env.APG_HOST ?? '0.0.0.0',
    dataDir: path.resolve(env.APG_PROGRESS_DATA_DIR ?? path.join(ROOT_DIR, 'data', 'progress')),
    clientDir: path.join(ROOT_DIR, 'client', 'dist-progress'),
    onboardUrl: (env.APG_ONBOARD_URL ?? `http://127.0.0.1:${env.APG_PORT ?? 4310}`).replace(/\/+$/, ''),
    bridgeKey: bridgeKeyReader(env),
    secureCookies: env.APG_SECURE_COOKIES === '1',
  };
}
