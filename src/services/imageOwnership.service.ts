import { globalLog as logger } from '../configs/loggerConfig';
import * as imageReferenceRepository from '../repositories/imageReference.repository';
import { collapseToR2Key } from '../utils/signUrl';
import { notYourImages } from './upload.errors';
import { isInScopes, scopeSegmentOfKey, type ImageScope } from './upload.rules';

const IMAGE_KEY_FIELDS = ['cloudflareId', 'key', 'url'] as const;

function keysIn(value: unknown): string[] {
  if (typeof value === 'string') {
    if (!value) return [];
    const trimmed = value.trim();
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        return keysIn(JSON.parse(trimmed));
      } catch {
        return [collapseToR2Key(value)];
      }
    }
    return [collapseToR2Key(value)];
  }
  if (Array.isArray(value)) return value.flatMap(keysIn);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return IMAGE_KEY_FIELDS.flatMap((field) => (typeof record[field] === 'string' ? keysIn(record[field]) : []));
  }
  return [];
}

async function referencedKeys(scopes: ImageScope[]): Promise<Set<string>> {
  const values = await Promise.all(
    scopes.map((scope) =>
      scope.kind === 'store'
        ? imageReferenceRepository.findStoreImageValues(scope.id)
        : imageReferenceRepository.findMallImageValues(scope.id),
    ),
  );
  return new Set(values.flat().flatMap(keysIn));
}

export const normaliseKeys = (keys: string[]): string[] => keys.map((key) => collapseToR2Key(String(key)));

export async function assertOwnsImages(scopes: ImageScope[], keys: string[]): Promise<void> {
  const outside = keys.filter((key) => !isInScopes(key, scopes));
  if (outside.length === 0) return;

  const unscoped = outside.filter((key) => scopeSegmentOfKey(key) === null);
  const allUnscoped = unscoped.length === outside.length;
  const referenced = allUnscoped ? await referencedKeys(scopes) : null;

  if (!referenced || unscoped.some((key) => !referenced.has(key))) {
    logger.warn('[Upload] Refused to delete images outside the caller scope', { scopes, keys: outside });
    throw notYourImages();
  }
}
