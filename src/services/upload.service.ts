import { nanoid } from 'nanoid';
import path from 'path';
import { signR2Key } from '../utils/signUrl';
import { uploadStore, storeHolding } from './storage';

export interface UploadResult {
  key: string;
  signedUrl: string;
  cloudflareId: string;
  url: string;
  originalName: string;
  size: number;
  mimeType: string;
}

export async function uploadImage(
  file: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  folder: string = 'products',
): Promise<UploadResult> {
  const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
  const key = `${uploadStore.keyPrefix}${folder}/${nanoid(12)}${ext}`;

  await uploadStore.put(key, file);

  const signedUrl = await signR2Key(key);

  return {
    key,
    signedUrl,
    cloudflareId: key,
    url: signedUrl,
    originalName: file.originalname,
    size: file.size,
    mimeType: file.mimetype,
  };
}

export async function uploadMultipleImages(
  files: { buffer: Buffer; originalname: string; mimetype: string; size: number }[],
  folder: string = 'products',
): Promise<UploadResult[]> {
  return Promise.all(files.map((file) => uploadImage(file, folder)));
}

export async function deleteImage(key: string): Promise<void> {
  await storeHolding(key).remove(key);
}

export async function deleteMultipleImages(keys: string[]): Promise<void> {
  await Promise.all(keys.map((key) => deleteImage(key)));
}

export function extractKeyFromUrl(url: string): string | null {
  if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/')) {
    return url;
  }
  const { R2_PUBLIC_BASE_URL } = require('../configs/r2Config');
  if (url.startsWith(R2_PUBLIC_BASE_URL)) {
    return url.slice(R2_PUBLIC_BASE_URL.length + 1);
  }
  return null;
}
