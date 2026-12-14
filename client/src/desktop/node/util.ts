// node:util as the servers use it, for the desktop app.
export function promisify<T extends (...args: never[]) => unknown>(fn: T) {
  return (...args: unknown[]) =>
    new Promise((resolve, reject) => (fn as unknown as (...a: unknown[]) => void)(...args, (error: unknown, value: unknown) => (error ? reject(error) : resolve(value))));
}
export default { promisify };
