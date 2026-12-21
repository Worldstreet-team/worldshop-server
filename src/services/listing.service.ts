import { randomBytes } from 'node:crypto';
import createError from 'http-errors';
import prisma from '../configs/prismaConfig';
import { slugify } from '../utils/slugify';
import {
  annotateCompliance,
  assertListingStandards,
  getCategoryAttributes,
} from './listing-standards.service';
import { signProductRecord, signProductRecords, signStoreBranding } from '../utils/signUrl';
import { isVisibleStatus } from './subscription.service';
import { Prisma } from '../../generated/prisma';
import type {
  CreateListingInput,
  UpdateListingInput,
  ListingQueryInput,
} from '../validators/listing.validator';
import { dealProblem } from '../validators/listing.validator';

const VISIBLE_STORE_STATUSES: Prisma.EnumStoreStatusFilter = { in: ['ACTIVE', 'GRACE'] };

async function buildUniqueSlug(name: string, storeSlug?: string): Promise<string> {
  const base = slugify(name) || 'listing';
  const isFree = async (candidate: string) =>
    !(await prisma.product.findUnique({ where: { slug: candidate }, select: { id: true } }));

  if (await isFree(base)) return base;
  const owned = storeSlug ? `${base}-${storeSlug}` : base;
  if (owned !== base && (await isFree(owned))) return owned;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `${owned}-${randomBytes(3).toString('hex')}`;
    if (await isFree(candidate)) return candidate;
  }
  return `${owned}-${Date.now().toString(36)}`;
}

async function assertLeafCategory(categoryId: string) {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, name: true, isActive: true, parentId: true, _count: { select: { children: true } } },
  });

  if (!category || !category.isActive) throw createError(400, 'That category is not available');
  if (category._count.children > 0) {
    throw createError(400, `"${category.name}" is a top-level category — choose one of its subcategories`);
  }
  return category;
}

async function assertKnownAttributes(categoryId: string, attributes?: Record<string, unknown>) {
  if (!attributes || Object.keys(attributes).length === 0) return;

  const defined = await getCategoryAttributes(categoryId);
  const names = new Set(defined.map((a) => a.name.toLowerCase()));
  const unknown = Object.keys(attributes).filter((k) => !names.has(k.toLowerCase()));

  if (unknown.length) {
    throw createError(
      400,
      `This category has no attribute named ${unknown.map((u) => `"${u}"`).join(', ')}. ` +
        'Use a custom field for details the category does not define.',
    );
  }
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

export function withLiveDeal<T extends { compareAtPrice?: number | null; dealEndsAt?: Date | null }>(
  listing: T,
  now = new Date(),
): T {
  if (listing.dealEndsAt && listing.dealEndsAt > now && listing.compareAtPrice != null) return listing;
  return { ...listing, compareAtPrice: null, dealEndsAt: null };
}

export async function createListing(
  store: { id: string; slug?: string; country: string; state: string; city: string | null },
  input: CreateListingInput,
) {
  await assertLeafCategory(input.categoryId);
  await assertKnownAttributes(input.categoryId, input.attributes);

  const slug = await buildUniqueSlug(input.name, store.slug);

  return prisma.product.create({
    data: {
      name: input.name,
      slug,
      description: input.description,
      shortDesc: input.shortDesc,
      categoryId: input.categoryId,
      storeId: store.id,

      priceType: input.priceType,
      basePrice: input.basePrice ?? 0,
      maxPrice: input.maxPrice,
      isNegotiable: input.isNegotiable,
      compareAtPrice: input.compareAtPrice ?? null,
      dealEndsAt: input.dealEndsAt ?? null,

      condition: input.condition,
      brand: input.brand,
      material: input.material,
      tags: input.tags,
      images: toJson(input.images),
      attributes: input.attributes ? toJson(input.attributes) : undefined,
      customFields: toJson(input.customFields.map((f, i) => ({ ...f, sortOrder: i }))),

      country: input.country ?? store.country,
      state: input.state ?? store.state,
      city: input.city ?? store.city,

      status: 'DRAFT',
      variants: input.variants.length
        ? {
            create: input.variants.map((v) => ({
              name: v.name,
              attributes: toJson(v.attributes),
              price: v.price,
              isAvailable: v.isAvailable ?? true,
              images: toJson(v.images ?? []),
            })),
          }
        : undefined,
    },
    include: { variants: true, category: true },
  });
}

async function ownedListing(storeId: string, listingId: string) {
  const listing = await prisma.product.findFirst({
    where: { id: listingId, storeId },
    include: { variants: true },
  });
  if (!listing) throw createError(404, 'Listing not found');
  return listing;
}

export async function updateListing(storeId: string, listingId: string, input: UpdateListingInput) {
  const listing = await ownedListing(storeId, listingId);

  if (listing.status === 'REMOVED') {
    throw createError(403, 'This listing was removed by an administrator and cannot be edited');
  }

  const now = new Date();
  const touchesDeal = input.compareAtPrice !== undefined || input.dealEndsAt !== undefined;
  const touchesPrice = input.basePrice !== undefined || input.priceType !== undefined;
  const liveDeal = !!listing.dealEndsAt && listing.dealEndsAt > now && listing.compareAtPrice != null;
  if (touchesDeal || (touchesPrice && liveDeal)) {
    const problem = dealProblem(
      {
        priceType: input.priceType ?? listing.priceType,
        basePrice: input.basePrice !== undefined ? input.basePrice : listing.basePrice,
        compareAtPrice: input.compareAtPrice !== undefined ? input.compareAtPrice : listing.compareAtPrice,
        dealEndsAt: input.dealEndsAt !== undefined ? input.dealEndsAt : listing.dealEndsAt,
      },
      now,
    );
    if (problem) {
      throw createError(400, problem.message);
    }
  }

  const categoryId = input.categoryId ?? listing.categoryId;
  if (input.categoryId) await assertLeafCategory(input.categoryId);
  if (input.attributes && categoryId) await assertKnownAttributes(categoryId, input.attributes);

  if (input.variants) {
    await prisma.productVariant.deleteMany({ where: { productId: listingId } });
  }

  return prisma.product.update({
    where: { id: listingId },
    data: {
      name: input.name,
      description: input.description,
      shortDesc: input.shortDesc,
      categoryId: input.categoryId,
      priceType: input.priceType,
      basePrice: input.basePrice ?? undefined,
      maxPrice: input.maxPrice,
      isNegotiable: input.isNegotiable,
      compareAtPrice: input.compareAtPrice,
      dealEndsAt: input.dealEndsAt,
      condition: input.condition,
      brand: input.brand,
      material: input.material,
      tags: input.tags,
      images: input.images ? toJson(input.images) : undefined,
      attributes: input.attributes ? toJson(input.attributes) : undefined,
      customFields: input.customFields
        ? toJson(input.customFields.map((f, i) => ({ ...f, sortOrder: i })))
        : undefined,
      country: input.country,
      state: input.state,
      city: input.city,
      ...(input.variants
        ? {
            variants: {
              create: input.variants.map((v) => ({
                name: v.name,
                attributes: toJson(v.attributes),
                price: v.price,
                isAvailable: v.isAvailable ?? true,
                images: toJson(v.images ?? []),
              })),
            },
          }
        : {}),
    },
    include: { variants: true, category: true },
  });
}

export type PublishResult = {
  listing: { id: string; status: string; publishedAt: Date | null };
  publiclyVisible: boolean;
  message: string;
};

export async function publishListing(
  store: { id: string; status: string },
  listingId: string,
): Promise<PublishResult> {
  const listing = await ownedListing(store.id, listingId);

  if (listing.status === 'REMOVED') {
    throw createError(403, 'This listing was removed by an administrator');
  }

  if (!listing.categoryId) throw createError(400, 'Choose a category before publishing');
  await assertLeafCategory(listing.categoryId);

  await assertListingStandards({
    categoryId: listing.categoryId,
    images: listing.images,
    brand: listing.brand,
    material: listing.material,
    attributes: (listing.attributes as Record<string, unknown> | null) ?? null,
    variants: listing.variants,
  });

  const updated = await prisma.product.update({
    where: { id: listingId },
    data: {
      status: 'PUBLISHED',
      publishedAt: listing.publishedAt ?? new Date(),
      isActive: true,
    },
    select: { id: true, status: true, publishedAt: true },
  });

  await refreshListingCount(store.id);

  const publiclyVisible = isVisibleStatus(store.status);
  return {
    listing: updated,
    publiclyVisible,
    message: publiclyVisible
      ? 'Listing is live.'
      : 'Listing is ready. It becomes visible to buyers as soon as your subscription is active.',
  };
}

export async function unpublishListing(storeId: string, listingId: string) {
  await ownedListing(storeId, listingId);
  const updated = await prisma.product.update({
    where: { id: listingId },
    data: { status: 'HIDDEN', isActive: false },
    select: { id: true, status: true },
  });
  await refreshListingCount(storeId);
  return updated;
}

export async function deleteListing(storeId: string, listingId: string) {
  await ownedListing(storeId, listingId);
  await prisma.productVariant.deleteMany({ where: { productId: listingId } });
  await prisma.product.delete({ where: { id: listingId } });
  await refreshListingCount(storeId);
}

async function refreshListingCount(storeId: string) {
  const count = await prisma.product.count({ where: { storeId, status: 'PUBLISHED' } });
  await prisma.store.update({ where: { id: storeId }, data: { listingCount: count } });
}

export async function listMyListings(storeId: string, query: ListingQueryInput) {
  const where: Prisma.ProductWhereInput = {
    storeId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  const [listings, total] = await Promise.all([
    prisma.product.findMany({
      where,
      include: { variants: true, category: { select: { id: true, name: true, slug: true } } },
      orderBy: { updatedAt: 'desc' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.product.count({ where }),
  ]);

  const annotated = await annotateCompliance(listings);
  return { listings: await signProductRecords(annotated), total };
}

export async function getMyListing(storeId: string, listingId: string) {
  const listing = await prisma.product.findFirst({
    where: { id: listingId, storeId },
    include: { variants: true, category: true },
  });
  return listing ? signProductRecord(listing) : listing;
}

export async function getCategoryFormSpec(categoryId: string) {
  const category = await assertLeafCategory(categoryId);
  const attributes = await getCategoryAttributes(categoryId);

  return {
    categoryId: category.id,
    attributes: attributes.map((a) => ({
      name: a.name,
      type: a.type,
      options: a.options,
      isRequired: a.isRequired,
      appliesTo: a.appliesTo,
      isFilterable: a.isFilterable,
      sortOrder: a.sortOrder,
    })),
    customFieldsAllowed: true,
  };
}

const PUBLIC_LISTING_INCLUDE = {
  variants: true,
  category: { select: { id: true, name: true, slug: true, parentId: true } },
  store: {
    select: {
      id: true, name: true, slug: true, logo: true, verificationTier: true,
      country: true, state: true, city: true, phone: true, whatsapp: true, website: true,
      avgRating: true, reviewCount: true, listingCount: true,
      responseRate: true, avgResponseMins: true, createdAt: true,
    },
  },
} as const;

export async function getPublicListing(idOrSlug: string) {
  const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrSlug);

  const listing = await prisma.product.findFirst({
    where: {
      ...(isObjectId ? { id: idOrSlug } : { slug: idOrSlug }),
      status: 'PUBLISHED',
      store: { is: { status: VISIBLE_STORE_STATUSES } },
    },
    include: PUBLIC_LISTING_INCLUDE,
  });
  if (!listing) return null;

  prisma.product
    .update({ where: { id: listing.id }, data: { viewCount: { increment: 1 } } })
    .catch(() => undefined);

  const signed = await signProductRecord(withLiveDeal(listing));
  if (signed.store) signed.store = await signStoreBranding(signed.store);
  return signed;
}

export async function listStoreListings(
  storeId: string,
  opts: { page: number; limit: number; categoryId?: string; search?: string },
) {
  const where: Prisma.ProductWhereInput = {
    storeId,
    status: 'PUBLISHED',
    ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
    ...(opts.search ? { name: { contains: opts.search, mode: 'insensitive' } } : {}),
  };

  const [listings, total] = await Promise.all([
    prisma.product.findMany({
      where,
      include: {
        variants: true,
        category: { select: { id: true, name: true, slug: true } },
      },
      orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
      skip: (opts.page - 1) * opts.limit,
      take: opts.limit,
    }),
    prisma.product.count({ where }),
  ]);

  return { listings: await signProductRecords(listings.map((l) => withLiveDeal(l))), total };
}

export async function listPublicListings(query: {
  page: number;
  limit: number;
  categoryId?: string;
  country?: string;
  state?: string;
  search?: string;
  condition?: string;
  attributes?: Record<string, string>;
  deals?: boolean;
}) {
  const now = new Date();
  const where: Prisma.ProductWhereInput = {
    status: 'PUBLISHED',
    store: { is: { status: VISIBLE_STORE_STATUSES } },
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.country ? { country: query.country } : {}),
    ...(query.state ? { state: query.state } : {}),
    ...(query.condition ? { condition: query.condition } : {}),
    ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}),
    ...(query.deals ? { compareAtPrice: { gt: 0 }, dealEndsAt: { gt: now } } : {}),
    ...(query.attributes && Object.keys(query.attributes).length
      ? {
          AND: Object.entries(query.attributes).map(([name, value]) => ({
            attributes: { equals: { [name]: value } } as Prisma.JsonFilter,
          })),
        }
      : {}),
  };

  const [listings, total] = await Promise.all([
    prisma.product.findMany({
      where,
      include: {
        variants: true,
        category: { select: { id: true, name: true, slug: true } },
        store: { select: { id: true, name: true, slug: true, country: true, state: true, verificationTier: true } },
      },
      orderBy: query.deals
        ? [{ dealEndsAt: 'asc' }, { publishedAt: 'desc' }]
        : [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.product.count({ where }),
  ]);

  return { listings: await signProductRecords(listings.map((l) => withLiveDeal(l, now))), total };
}
