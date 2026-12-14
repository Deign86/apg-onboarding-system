// express-rate-limit and helmet for the desktop app: they guard a server on a network, and nothing reaches the page's
// servers from outside it.
const passThrough = () => (_req: unknown, _res: unknown, next: () => void) => next();
export const rateLimit = passThrough;
export default passThrough;
