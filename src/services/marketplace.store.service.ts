import createError from 'http-errors';
import prisma from '../configs/prismaConfig';
import { slugify } from '../utils/slugify';
import { signStoreBranding } from '../utils/signUrl';
import { createSubscription, isVisibleStatus } from './subscription.service';
import type { CreateStoreInput, UpdateStoreInput } from '../validators/store.validator';
import { Prisma } from '../../generated/prisma';

const VISIBLE_STATUSES: Prisma.EnumStoreStatusFilter = { in: ['ACTIVE', 'GRACE'] };

export const PUBLIC_STORE_SELECT = {
  id: true, name: true, slug: true, description: true, logo: true, banner: true,
  phone: true, whatsapp: true, website: true,
  country: true, state: true, city: true, address: true, openingHours: true,
  status: true, verificationTier: true, verifiedAt: true,
  avgRating: true, reviewCount: true, listingCount: true,
  responseRate: true, avgResponseMins: true,
  kind: true, mallId: true,
  mall: { select: { name: true, slug: true, status: true } },
  createdAt: true,
} satisfies Prisma.StoreSelect;

export type PublicStore = Prisma.StoreGetPayload<{ select: typeof PUBLIC_STORE_SELECT }>;

const DEFAULT_RESERVED_SLUGS = [
  'admin', 'vendor', 'vendors', 'account', 'auth', 'store', 'stores', 'api',
  'checkout', 'cart', 'search', 'category', 'categories', 'me', 'plans', 'new',
  'mall', 'malls',
];

function getReservedSlugs(): string[] {
  const env = process.env.RESERVED_STORE_SLUGS;
  if (env) return env.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return DEFAULT_RESERVED_SLUGS;
}

export async function buildUniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  if (!base) {
    throw createError(400, 'Store name must contain at least one letter or number');
  }
  if (getReservedSlugs().includes(base)) {
    throw createError(400, `"${name}" is a reserved name — please choose another`);
  }

  for (let suffix = 0; suffix < 50; suffix += 1) {
    const candidate = suffix === 0 ? base : `${base}-${suffix + 1}`;
    const taken = await prisma.store.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw createError(409, 'Too many stores share that name — please choose another');
}

export async function createStore(ownerId: string, input: CreateStoreInput) {
  const profile = await prisma.userProfile.findUnique({
    where: { userId: ownerId },
    select: { id: true, email: true },
  });
  if (!profile) throw createError(404, 'Complete your profile before creating a store');

  const existing = await prisma.store.findFirst({
    where: { ownerId, kind: 'PERSONAL' },
    select: { id: true },
  });
  if (existing) throw createError(409, 'You already have a store');

  const slug = await buildUniqueSlug(input.name);

  const store = await prisma.store.create({
    data: {
      ownerId,
      kind: 'PERSONAL',
      name: input.name,
      slug,
      description: input.description,
      phone: input.phone,
      whatsapp: input.whatsapp,
      email: input.email ?? profile.email,
      website: input.website,
      country: input.country,
      state: input.state,
      city: input.city,
      address: input.address,
      status: 'DRAFT',
    },
  });

  const personalStores = await prisma.store.findMany({
    where: { ownerId, kind: 'PERSONAL' },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  if (personalStores[0]?.id !== store.id) {
    await prisma.store.delete({ where: { id: store.id } });
    throw createError(409, 'You already have a store');
  }

  await createSubscription(store.id, input.planCode);

  return getMyStore(ownerId);
}

export async function getMyStore(ownerId: string) {
  const store = await prisma.store.findFirst({
    where: { ownerId, kind: 'PERSONAL' },
    include: {
      subscription: { include: { plan: true } },
    },
  });
  if (!store) throw createError(404, 'You do not have a store yet');

  return {
    ...(await signStoreBranding(store)),
    isPubliclyVisible: isVisibleStatus(store.status),
  };
}

export async function updateStore(ownerId: string, input: UpdateStoreInput) {
  const store = await prisma.store.findFirst({ where: { ownerId, kind: 'PERSONAL' } });
  if (!store) throw createError(404, 'You do not have a store yet');
  if (store.status === 'BANNED') throw createError(403, 'This store has been banned');

  const slug = input.regenerateSlug && input.name ? await buildUniqueSlug(input.name) : undefined;

  return prisma.store.update({
    where: { id: store.id },
    data: {
      name: input.name,
      description: input.description,
      logo: input.logo,
      banner: input.banner,
      phone: input.phone,
      whatsapp: input.whatsapp,
      email: input.email,
      website: input.website,
      country: input.country,
      state: input.state,
      city: input.city,
      address: input.address,
      openingHours: input.openingHours as Prisma.InputJsonValue | undefined,
      ...(slug ? { slug } : {}),
    },
  });
}

export async function getPublicStoreBySlug(slug: string): Promise<PublicStore | null> {
  const store = await prisma.store.findUnique({ where: { slug }, select: PUBLIC_STORE_SELECT });
  if (!store || !isVisibleStatus(store.status)) return null;
  return signStoreBranding(store);
}

export async function listPublicStores(opts: { page: number; limit: number; country?: string; state?: string }) {
  const where: Prisma.StoreWhereInput = {
    status: VISIBLE_STATUSES,
    listings: { some: { status: 'PUBLISHED' } },
    ...(opts.country ? { country: opts.country } : {}),
    ...(opts.state ? { state: opts.state } : {}),
  };

  const [stores, total] = await Promise.all([
    prisma.store.findMany({
      where,
      select: PUBLIC_STORE_SELECT,
      orderBy: [{ listingCount: 'desc' }, { createdAt: 'desc' }],
      skip: (opts.page - 1) * opts.limit,
      take: opts.limit,
    }),
    prisma.store.count({ where }),
  ]);

  return { stores: await Promise.all(stores.map(signStoreBranding)), total };
}
