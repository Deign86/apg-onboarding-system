// node:url for the desktop app: the servers only work out their own folder with it, which the page does not have.
export const fileURLToPath = (url: string | URL) => new URL(String(url)).pathname;
export const pathToFileURL = (path: string) => new URL(`file://${path}`);
export default { fileURLToPath, pathToFileURL };
