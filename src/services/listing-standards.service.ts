import prisma from '../configs/prismaConfig';
import createError from 'http-errors';
import type { CategoryAttribute } from '../../generated/prisma';

export interface ListingState {
  categoryId: string | null;
  images: unknown;
  brand?: string | null;
  material?: string | null;
  attributes?: Record<string, unknown> | null;
  variants: Array<{ attributes: unknown }>;
}

export interface ComplianceResult {
  compliant: boolean;
  problems: string[];
}

const PRODUCT_FIELDS: Record<string, 'brand' | 'material'> = {
  brand: 'brand',
  material: 'material',
};

function imageCount(images: unknown): number {
  return Array.isArray(images) ? images.length : 0;
}

function variantAttributes(variant: { attributes: unknown }): Record<string, string> {
  return variant.attributes && typeof variant.attributes === 'object' && !Array.isArray(variant.attributes)
    ? (variant.attributes as Record<string, string>)
    : {};
}

export async function getCategoryAttributes(categoryId: string): Promise<CategoryAttribute[]> {
  return prisma.categoryAttribute.findMany({
    where: { categoryId },
    orderBy: { sortOrder: 'asc' },
  });
}

export function computeCompliance(
  state: ListingState,
  attributes: CategoryAttribute[],
): ComplianceResult {
  const problems: string[] = [];

  if (!state.categoryId) {
    problems.push('A category is required');
  }

  if (imageCount(state.images) === 0) {
    problems.push('At least one product image is required');
  }

  for (const attr of attributes) {
    if (attr.appliesTo === 'PRODUCT') {
      const legacyField = PRODUCT_FIELDS[attr.name.toLowerCase()];
      const raw =
        state.attributes?.[attr.name] ??
        state.attributes?.[attr.name.toLowerCase()] ??
        (legacyField ? state[legacyField] : undefined);
      const value = raw == null || raw === '' ? undefined : String(raw);

      if (attr.isRequired && !value) {
        problems.push(`${attr.name} is required for this category`);
        continue;
      }
      if (!value) continue;

      if (attr.type === 'SELECT' && attr.options.length > 0 && !attr.options.includes(value)) {
        problems.push(
          `"${value}" is not a valid ${attr.name} (allowed: ${attr.options.join(', ')})`,
        );
      }
      if (attr.type === 'NUMBER' && Number.isNaN(Number(value))) {
        problems.push(`${attr.name} must be a number`);
      }
      continue;
    }

    if (attr.isRequired && state.variants.length === 0) {
      problems.push(`This category requires variants with ${attr.name} (e.g. one per ${attr.name.toLowerCase()})`);
      continue;
    }

    state.variants.forEach((variant, index) => {
      const attrs = variantAttributes(variant);
      const value = attrs[attr.name] ?? attrs[attr.name.toLowerCase()];

      if (attr.isRequired && !value) {
        problems.push(`Variant ${index + 1} is missing ${attr.name}`);
        return;
      }
      if (value && attr.type === 'SELECT' && attr.options.length > 0 && !attr.options.includes(value)) {
        problems.push(
          `Variant ${index + 1}: "${value}" is not a valid ${attr.name} (allowed: ${attr.options.join(', ')})`,
        );
      }
    });
  }

  return { compliant: problems.length === 0, problems };
}

export async function assertListingStandards(state: ListingState): Promise<void> {
  const attributes = state.categoryId
    ? await getCategoryAttributes(state.categoryId)
    : [];
  const { compliant, problems } = computeCompliance(state, attributes);

  if (!compliant) {
    throw createError(400, `Listing does not meet the requirements: ${problems.join('; ')}`);
  }
}

function categoryProblems(
  category: { name: string; isActive: boolean; childCount: number } | undefined,
): string[] {
  if (!category || !category.isActive) return ['That category is not available'];
  if (category.childCount > 0) {
    return [`"${category.name}" is a top-level category — choose one of its subcategories`];
  }
  return [];
}

export async function annotateCompliance<
  T extends {
    categoryId: string | null;
    images: unknown;
    brand: string | null;
    material: string | null;
    variants: Array<{ attributes: unknown }>;
  },
>(products: T[]): Promise<Array<T & { compliance: ComplianceResult }>> {
  const categoryIds = [...new Set(products.map((p) => p.categoryId).filter((id): id is string => !!id))];

  const [attributes, categories] = await Promise.all([
    categoryIds.length
      ? prisma.categoryAttribute.findMany({ where: { categoryId: { in: categoryIds } } })
      : Promise.resolve([]),
    categoryIds.length
      ? prisma.category.findMany({
          where: { id: { in: categoryIds } },
          select: { id: true, name: true, isActive: true, _count: { select: { children: true } } },
        })
      : Promise.resolve([]),
  ]);

  const byCategory = new Map<string, CategoryAttribute[]>();
  for (const attr of attributes) {
    const list = byCategory.get(attr.categoryId) ?? [];
    list.push(attr);
    byCategory.set(attr.categoryId, list);
  }

  const categoryById = new Map(
    categories.map((c) => [c.id, { name: c.name, isActive: c.isActive, childCount: c._count.children }]),
  );

  return products.map((product) => {
    const attrs = product.categoryId ? (byCategory.get(product.categoryId) ?? []) : [];
    const base = computeCompliance(product, attrs);
    const catProblems = product.categoryId
      ? categoryProblems(categoryById.get(product.categoryId))
      : [];
    const problems = [...catProblems, ...base.problems];

    return { ...product, compliance: { compliant: problems.length === 0, problems } };
  });
}
