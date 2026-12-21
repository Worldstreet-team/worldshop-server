import path from 'path';
import { promises as fs } from 'fs';
import createError from 'http-errors';
import { LOCAL_UPLOAD_DIR, LOCAL_UPLOAD_PREFIX } from '../../utils/localUploads';
import type { ImageStore } from './types';

function filePath(key: string): string {
  const full = path.resolve(LOCAL_UPLOAD_DIR, key.slice(LOCAL_UPLOAD_PREFIX.length));
  if (!full.startsWith(LOCAL_UPLOAD_DIR + path.sep)) {
    throw createError(400, 'Invalid upload folder');
  }
  return full;
}

export const localStore: ImageStore = {
  keyPrefix: LOCAL_UPLOAD_PREFIX,

  async put(key, file) {
    const target = filePath(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.buffer);
  },

  async remove(key) {
    await fs.rm(filePath(key), { force: true });
  },
};
