import path from 'path';
import {
  IS_PROD,
  PORT,
  R2_ACCOUNT_ID,
  R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY,
  R2_BUCKET_NAME,
} from '../configs/envConfig';

export const LOCAL_UPLOAD_PREFIX = 'local-uploads/';
export const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), '.local-uploads');

const r2Configured = Boolean(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET_NAME);

export const USE_LOCAL_UPLOADS = !IS_PROD && !r2Configured;

export const isLocalUploadKey = (key: string): boolean => key.startsWith(LOCAL_UPLOAD_PREFIX);

export const localUploadUrl = (key: string): string => `http://localhost:${PORT || 3000}/${key}`;
