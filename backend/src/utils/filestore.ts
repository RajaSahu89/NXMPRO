import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import { rootPrisma } from '../config/prisma';

const key = (file: string) => path.relative(env.uploadDir, file).split(path.sep).join('/');

export const putRemote = async (file: string, _mimeType?: string) => {
  const data = await fs.promises.readFile(file);
  await rootPrisma.storedFile.create({ data: { key: key(file), data } });
};
export const deleteRemote = (file: string) => {
  rootPrisma.storedFile.deleteMany({ where: { key: key(file) } }).catch((e) => console.error('File delete failed:', e.message));
};
export const ensureLocal = async (file: string) => {
  if (fs.existsSync(file)) return;
  const row = await rootPrisma.storedFile.findUnique({ where: { key: key(file) } });
  if (!row) return;
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(file, row.data);
};
