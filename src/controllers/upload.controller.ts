import { Request, Response, NextFunction } from 'express';
import catchAsync from '../utils/catchAsync';
import * as uploadService from '../services/upload.service';
import { assertOwnsImages, normaliseKeys } from '../services/imageOwnership.service';
import { invalidFolder, missingImageScope, noFilesProvided, noKeysProvided } from '../services/upload.errors';
import { DEFAULT_UPLOAD_FOLDER, isSafeFolder, scopedFolder, type ImageScope } from '../services/upload.rules';

type UploadedFile = { buffer: Buffer; originalname: string; mimetype: string; size: number };

function filesOf(req: Request): UploadedFile[] {
  const files = (req as Request & { files?: UploadedFile[] }).files;
  if (!files || files.length === 0) throw noFilesProvided();
  return files;
}

function folderOf(req: Request): string {
  const folder = typeof req.query.folder === 'string' && req.query.folder ? req.query.folder : DEFAULT_UPLOAD_FOLDER;
  if (!isSafeFolder(folder)) throw invalidFolder();
  return folder;
}

function keysOf(req: Request): string[] {
  const keys = (req.body as { keys?: unknown } | undefined)?.keys;
  if (!Array.isArray(keys) || keys.length === 0 || keys.some((key) => typeof key !== 'string' || !key)) {
    throw noKeysProvided();
  }
  return normaliseKeys(keys as string[]);
}

function scopesOf(req: Request): ImageScope[] {
  const scopes: ImageScope[] = [];
  if (req.store) scopes.push({ kind: 'store', id: req.store.id });
  if (req.mall) scopes.push({ kind: 'mall', id: req.mall.id });
  if (scopes.length === 0) throw missingImageScope();
  return scopes;
}

export const adminUploadImages = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const results = await uploadService.uploadMultipleImages(filesOf(req), folderOf(req));
  res.status(201).json({ success: true, data: results });
});

export const adminDeleteImages = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const keys = keysOf(req);
  await uploadService.deleteMultipleImages(keys);
  res.status(200).json({ success: true, message: `${keys.length} image(s) deleted.` });
});

export const uploadOwnImages = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const [scope] = scopesOf(req);
  const results = await uploadService.uploadMultipleImages(filesOf(req), scopedFolder(folderOf(req), scope));
  res.status(201).json({ success: true, data: results });
});

export const deleteOwnImages = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const keys = keysOf(req);
  await assertOwnsImages(scopesOf(req), keys);
  await uploadService.deleteMultipleImages(keys);
  res.status(200).json({ success: true, message: `${keys.length} image(s) deleted.` });
});
