import { USE_LOCAL_UPLOADS, isLocalUploadKey } from '../../utils/localUploads';
import { localStore } from './local.store';
import { r2Store } from './r2.store';
import type { ImageStore } from './types';

export type { ImageStore, StoredFile } from './types';

export const uploadStore: ImageStore = USE_LOCAL_UPLOADS ? localStore : r2Store;

export const storeHolding = (key: string): ImageStore => (isLocalUploadKey(key) ? localStore : r2Store);
