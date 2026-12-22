import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { existsSync } from 'fs';
import path from 'path';
import type { Request, Response } from 'express';
import prisma from '../../configs/prismaConfig';
import { createTestUser } from '../helpers';
import * as uploadController from '../../controllers/upload.controller';
import * as uploadService from '../../services/upload.service';
import { assertOwnsImages } from '../../services/imageOwnership.service';
import { isInScopes, isSafeFolder, scopedFolder, scopeSegmentOfKey } from '../../services/upload.rules';
import { LOCAL_UPLOAD_DIR, LOCAL_UPLOAD_PREFIX } from '../../utils/localUploads';

const PREFIX = 'imgown-';
const SLUG = 'imgown';
const PIXEL = Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64');

async function cleanup() {
  const stores = await prisma.store.findMany({ where: { ownerId: { startsWith: PREFIX } }, select: { id: true } });
  const storeIds = stores.map((store) => store.id);
  if (storeIds.length) {
    await prisma.product.deleteMany({ where: { storeId: { in: storeIds } } });
    await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
  }
  await prisma.mall.deleteMany({ where: { ownerId: { startsWith: PREFIX } } });
  await prisma.userProfile.deleteMany({ where: { userId: { startsWith: PREFIX } } });
}

async function makeStore(name: string, extra: Record<string, unknown> = {}) {
  const ownerId = `${PREFIX}${name}`;
  await createTestUser({ userId: ownerId });
  return prisma.store.create({
    data: { ownerId, name: `${name} Store`, slug: `${SLUG}-${name}`, state: 'Lagos', status: 'ACTIVE', ...extra },
  });
}

function makeListing(storeId: string, images: unknown) {
  return prisma.product.create({
    data: {
      name: `${SLUG} listing`,
      slug: `${SLUG}-l-${Math.random().toString(36).slice(2, 10)}`,
      description: 'A listing used for image ownership tests',
      basePrice: 5000,
      storeId,
      images: images as never,
    },
  });
}

const storeScope = (id: string) => ({ kind: 'store' as const, id });
const mallScope = (id: string) => ({ kind: 'mall' as const, id });

const fileOnDisk = (key: string) => existsSync(path.join(LOCAL_UPLOAD_DIR, key.slice(LOCAL_UPLOAD_PREFIX.length)));

type Next = (err?: { statusCode?: number; message?: string }) => void;

function call(handler: unknown, req: Partial<Request>) {
  return new Promise<{ status: number; body: any }>((resolve) => {
    let status = 200;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json(body: unknown) {
        resolve({ status, body });
        return res;
      },
    };
    const next: Next = (err) => resolve({ status: err?.statusCode ?? 500, body: { message: err?.message } });
    (handler as (req: Request, res: Response, next: Next) => void)(req as Request, res as unknown as Response, next);
  });
}

const upload = (store: { id: string }, folder?: string) =>
  call(uploadController.uploadOwnImages, {
    store: store as Request['store'],
    query: folder ? { folder } : {},
    files: [{ buffer: PIXEL, originalname: 'pixel.gif', mimetype: 'image/gif', size: PIXEL.length }],
  } as unknown as Partial<Request>);

const remove = (store: { id: string }, keys: unknown) =>
  call(uploadController.deleteOwnImages, { store: store as Request['store'], body: { keys } } as Partial<Request>);

describe('image ownership', () => {
  beforeEach(cleanup);
  afterAll(cleanup);

  it('reads the owner from the folder a key sits in', () => {
    const id = 'a'.repeat(24);
    const key = `${scopedFolder('products', storeScope(id))}/abc.jpg`;

    expect(key).toBe(`products/store-${id}/abc.jpg`);
    expect(scopeSegmentOfKey(key)).toBe(`store-${id}`);
    expect(scopeSegmentOfKey(`local-uploads/${key}`)).toBe(`store-${id}`);
    expect(scopeSegmentOfKey('products/abc.jpg')).toBeNull();
    expect(isInScopes(key, [storeScope(id)])).toBe(true);
    expect(isInScopes(key, [storeScope('b'.repeat(24))])).toBe(false);
    expect(isInScopes(key, [mallScope(id)])).toBe(false);
  });

  it('accepts only plain folder names', () => {
    expect(isSafeFolder('products')).toBe(true);
    expect(isSafeFolder('hero')).toBe(true);
    expect(isSafeFolder('../outside')).toBe(false);
    expect(isSafeFolder('a/b')).toBe(false);
    expect(isSafeFolder('')).toBe(false);
  });

  it('stores a seller upload under their own store and lets them delete it', async () => {
    const store = await makeStore('own');

    const uploaded = await upload(store);
    expect(uploaded.status).toBe(201);
    const key: string = uploaded.body.data[0].key;
    expect(scopeSegmentOfKey(key)).toBe(`store-${store.id}`);
    expect(fileOnDisk(key)).toBe(true);

    const removed = await remove(store, [key]);
    expect(removed.status).toBe(200);
    expect(fileOnDisk(key)).toBe(false);
  });

  it('refuses to delete another store\'s upload and leaves the file in place', async () => {
    const victim = await makeStore('victim');
    const attacker = await makeStore('attacker');
    const key: string = (await upload(victim)).body.data[0].key;

    const refused = await remove(attacker, [key]);
    expect(refused.status).toBe(403);
    expect(fileOnDisk(key)).toBe(true);

    await uploadService.deleteImage(key);
  });

  it('refuses the whole request when one key belongs to someone else', async () => {
    const victim = await makeStore('victim2');
    const attacker = await makeStore('attacker2');
    const theirs: string = (await upload(victim)).body.data[0].key;
    const mine: string = (await upload(attacker)).body.data[0].key;

    const refused = await remove(attacker, [mine, theirs]);
    expect(refused.status).toBe(403);
    expect(fileOnDisk(mine)).toBe(true);
    expect(fileOnDisk(theirs)).toBe(true);

    await uploadService.deleteMultipleImages([mine, theirs]);
  });

  it('refuses images that belong to the platform, such as hero slides and categories', async () => {
    const store = await makeStore('platform');

    await expect(assertOwnsImages([storeScope(store.id)], ['hero/abc.jpg'])).rejects.toMatchObject({ statusCode: 403 });
    await expect(assertOwnsImages([storeScope(store.id)], ['categories/abc.jpg'])).rejects.toMatchObject({ statusCode: 403 });
  });

  it('lets a store delete older images only when its own records point at them', async () => {
    const owner = await makeStore('legacy', { logo: 'stores/old-logo.jpg' });
    const other = await makeStore('legacy-other');
    await makeListing(owner.id, [
      { cloudflareId: 'products/old-photo.jpg', url: 'https://example.r2.dev/products/old-photo.jpg?X-Amz-Signature=x' },
      { url: 'https://example.r2.dev/products/url-only.jpg?X-Amz-Signature=x' },
    ]);

    const keys = ['products/old-photo.jpg', 'products/url-only.jpg', 'stores/old-logo.jpg'];
    await expect(assertOwnsImages([storeScope(owner.id)], keys)).resolves.toBeUndefined();
    await expect(assertOwnsImages([storeScope(other.id)], keys)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('lets a mall delete older branding only for itself and its own stores', async () => {
    const ownerId = `${PREFIX}mall-owner`;
    await createTestUser({ userId: ownerId });
    const mall = await prisma.mall.create({
      data: { ownerId, name: 'Test Mall', slug: `${SLUG}-mall`, state: 'Lagos', logo: 'malls/old-mall-logo.jpg' },
    });
    await makeStore('substore', { kind: 'MALL_SUBSTORE', mallId: mall.id, banner: 'malls/old-substore-banner.jpg' });
    const outsider = await makeStore('outsider', { logo: 'stores/outsider-logo.jpg' });

    await expect(
      assertOwnsImages([mallScope(mall.id)], ['malls/old-mall-logo.jpg', 'malls/old-substore-banner.jpg']),
    ).resolves.toBeUndefined();
    await expect(assertOwnsImages([mallScope(mall.id)], ['stores/outsider-logo.jpg'])).rejects.toMatchObject({ statusCode: 403 });
    await expect(assertOwnsImages([storeScope(outsider.id)], ['malls/old-mall-logo.jpg'])).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects bad input before touching storage', async () => {
    const store = await makeStore('input');

    expect((await remove(store, [])).status).toBe(400);
    expect((await remove(store, 'products/abc.jpg')).status).toBe(400);
    expect((await remove(store, [42])).status).toBe(400);
    expect((await upload(store, '../outside')).status).toBe(400);
    expect((await call(uploadController.deleteOwnImages, { body: { keys: ['products/abc.jpg'] } })).status).toBe(500);
  });
});
