import { createApp, createContext } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const ctx = createContext(config);
const app = createApp(ctx);

const server = app.listen(config.port, config.host, () => {
  console.log(`APG Daily Progress is running on http://localhost:${config.port}`);
  console.log(`Data folder: ${config.dataDir}`);
  console.log(`Interns and sign-in come from APG Onboard at ${config.onboardUrl}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
