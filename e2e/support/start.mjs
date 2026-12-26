// Starts the three built apps for the end-to-end tests (e2e.config.ts), on made-up data in a new temporary folder that
// is deleted when they stop. It never opens data/: that folder holds interns' personal information.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

const folder = mkdtempSync(path.join(tmpdir(), 'apg-e2e-'));
const env = {
  ...process.env,
  APG_HOST: '127.0.0.1',
  APG_DATA_DIR: folder,
  APG_CERTIFY_DATA_DIR: path.join(folder, 'certify'),
  APG_PROGRESS_DATA_DIR: path.join(folder, 'progress'),
  APG_BRIDGE_KEY: 'end-to-end-tests-only',
  // The addresses the built screens link to. A setting left over from a real install must not move them.
  APG_PORT: '4310',
  APG_CERTIFY_PORT: '4320',
  APG_PROGRESS_PORT: '4330',
};
for (const name of ['APG_ONBOARD_URL', 'APG_CERTIFY_URL', 'APG_PROGRESS_URL', 'APG_BRIDGE_KEY_FILE', 'APG_SECURE_COOKIES']) delete env[name];

const children = [];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  setTimeout(() => {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    process.exit(code);
  }, 500);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

/** Runs one of the apps' TypeScript files the way its own npm script does, without a shell between. */
function start(file) {
  const child = spawn(process.execPath, ['--import', 'tsx', file], { env, stdio: 'inherit' });
  children.push(child);
  return child;
}

function inUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect(Number(port), '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/** Starts an app that has to stay up: when one stops, they all do. */
function keep(file) {
  start(file).once('exit', (code) => stop(code ?? 1));
}

async function untilUp(ports) {
  for (const port of ports) {
    while (!stopping && !(await inUse(port))) await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

for (const port of [env.APG_PORT, env.APG_CERTIFY_PORT, env.APG_PROGRESS_PORT]) {
  if (await inUse(port)) {
    console.error(`Port ${port} is in use. Stop the copy of the apps that is running, then run the tests again.`);
    stop(1);
  }
}

if (!stopping) {
  start('server/src/seed.ts').once('exit', (code) => {
    if (code !== 0) return stop(code ?? 1);
    children.length = 0;
    // Onboard last: the tests start as soon as it answers, so the other two must be up by then.
    for (const file of ['certify/src/index.ts', 'progress/src/index.ts']) keep(file);
    void untilUp([env.APG_CERTIFY_PORT, env.APG_PROGRESS_PORT]).then(() => keep('server/src/index.ts'));
  });
}
