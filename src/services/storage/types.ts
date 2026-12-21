export interface StoredFile {
  buffer: Buffer;
  mimetype: string;
}

export interface ImageStore {
  keyPrefix: string;
  put(key: string, file: StoredFile): Promise<void>;
  remove(key: string): Promise<void>;
}
