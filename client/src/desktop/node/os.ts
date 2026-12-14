// node:os for the desktop app: the page has no network interfaces or folders of its own to report.
export const networkInterfaces = () => ({});
export const tmpdir = () => '/tmp';
export const homedir = () => '/';
export const hostname = () => 'desktop';
export const EOL = '\n';
export default { networkInterfaces, tmpdir, homedir, hostname, EOL };
