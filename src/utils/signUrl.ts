import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { r2Client, R2_BUCKET } from '../configs/r2Config';
import { isLocalUploadKey, localUploadUrl } from './localUploads';

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;
const CACHE_TTL_MS = 6 * 24 * 60 * 60 * 1000;

interface CacheEntry {
  url: string;
  expiresAt: number;
}

const urlCache = new Map<string, CacheEntry>();

function resolveR2Key(value: string): string | null {
  if (!value) return null;
  if (value.startsWith('/')) return null;
  if (value.startsWith('http://') || value.startsWith('https://')) {
    try {
      const key = new URL(value).pathname.replace(/^\//, '');
      return key || null;
    } catch {
      return null;
    }
  }
  return value;
}

export function collapseToR2Key(value: string): string {
  return resolveR2Key(value) ?? value;
}

async function signR2KeyUncached(
  r2Key: string,
  expiresIn: number = SEVEN_DAYS_SECONDS,
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET,
    Key: r2Key,
  });

  return getSignedUrl(r2Client, command, { expiresIn });
}

export async function signR2Key(
  key: string,
  expiresIn: number = SEVEN_DAYS_SECONDS,
): Promise<string> {
  const r2Key = resolveR2Key(key);
  if (!r2Key) return key;

  if (isLocalUploadKey(r2Key)) return localUploadUrl(r2Key);

  const cached = urlCache.get(r2Key);
  if (cached && cached.expiresAt > Date.now()) return cached.url;

  const url = await signR2KeyUncached(r2Key, expiresIn);
  urlCache.set(r2Key, { url, expiresAt: Date.now() + CACHE_TTL_MS });
  return url;
}

export async function signProductImages(
  images: unknown,
): Promise<Array<Record<string, unknown>>> {
  let parsed: Array<Record<string, unknown>> = [];

  try {
    parsed = Array.isArray(images)
      ? (images as Array<Record<string, unknown>>)
      : JSON.parse(images as string);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  return Promise.all(
    parsed.map(async (img) => {
      if (typeof img.cloudflareId === 'string' && img.cloudflareId) {
        return { ...img, url: await signR2Key(img.cloudflareId) };
      }

      if (typeof img.url === 'string' && img.url) {
        const r2Key = resolveR2Key(img.url);
        if (r2Key) {
          try {
            return { ...img, url: await signR2Key(r2Key) };
          } catch {
            // Signing failed — return the image as-is rather than dropping it
          }
        }
      }

      if (typeof img.key === 'string' && img.key) {
        try {
          return { ...img, url: await signR2Key(img.key) };
        } catch {
          // Signing failed — return the image as-is rather than dropping it
        }
      }

      return img;
    }),
  );
}

export async function signProductRecord<T extends { images?: unknown }>(
  product: T,
): Promise<T> {
  if (product.images) {
    (product as Record<string, unknown>).images = await signProductImages(
      product.images,
    );
  }
  return product;
}

export async function signProductRecords<T extends { images?: unknown }>(
  products: T[],
): Promise<T[]> {
  return Promise.all(products.map((p) => signProductRecord(p)));
}

export async function signCategoryRecord<T extends { image?: string | null }>(
  category: T,
): Promise<T> {
  if (category.image) {
    return { ...category, image: await signR2Key(category.image) };
  }
  return category;
}

export async function signCategoryRecords<T extends { image?: string | null }>(
  categories: T[],
): Promise<T[]> {
  return Promise.all(categories.map((c) => signCategoryRecord(c)));
}

export async function signStoreBranding<
  T extends { logo?: string | null; banner?: string | null },
>(store: T): Promise<T> {
  const out = { ...store };
  if (out.logo) out.logo = await signR2Key(out.logo);
  if (out.banner) out.banner = await signR2Key(out.banner);
  return out;
}
