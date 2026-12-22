export type ImageScope = { kind: 'store' | 'mall'; id: string };

const FOLDER = /^[a-z0-9-]{1,40}$/;
const SCOPE_SEGMENT = /^(store|mall)-[a-f\d]{24}$/i;

export const DEFAULT_UPLOAD_FOLDER = 'products';

export const isSafeFolder = (folder: string): boolean => FOLDER.test(folder);

export const scopeSegment = (scope: ImageScope): string => `${scope.kind}-${scope.id}`;

export const scopedFolder = (folder: string, scope: ImageScope): string => `${folder}/${scopeSegment(scope)}`;

export const scopeSegmentOfKey = (key: string): string | null => {
  const segments = key.split('/');
  const candidate = segments.length >= 2 ? segments[segments.length - 2] : '';
  return SCOPE_SEGMENT.test(candidate) ? candidate.toLowerCase() : null;
};

export const isInScopes = (key: string, scopes: ImageScope[]): boolean => {
  const segment = scopeSegmentOfKey(key);
  return segment !== null && scopes.some((scope) => scopeSegment(scope).toLowerCase() === segment);
};
