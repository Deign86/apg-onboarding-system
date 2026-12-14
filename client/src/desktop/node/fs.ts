// node:fs for the desktop app: the servers' records and files are in Keystone's Firebase here, never on this computer's
// disk, so whatever still reaches for the disk says so instead.
const away = (name: string) => () => {
  throw new Error(`Not in the desktop app: its records are in Keystone's Firebase (fs.${name}).`);
};
export const existsSync = () => false;
export const readFileSync = away('readFileSync');
export const writeFileSync = away('writeFileSync');
export const mkdirSync = away('mkdirSync');
export const readdirSync = away('readdirSync');
export const rmSync = away('rmSync');
export const unlinkSync = away('unlinkSync');
export const renameSync = away('renameSync');
export const statSync = away('statSync');
export const createReadStream = away('createReadStream');
export const createWriteStream = away('createWriteStream');
export const promises = {};
export default {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  rmSync,
  unlinkSync,
  renameSync,
  statSync,
  createReadStream,
  createWriteStream,
  promises,
};
