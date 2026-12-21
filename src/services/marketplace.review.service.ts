import createError from 'http-errors';
import prisma from '../configs/prismaConfig';
import type { Prisma } from '../../generated/prisma';

const PUBLIC_STATUSES: Prisma.EnumReviewStatusFilter = { in: ['PUBLISHED', 'FLAGGED'] };

export type ReviewEligibility = {
  canReview: boolean;
  wouldBeVerified: boolean;
  reason?: string;
  conversationId?: string;
};

export async function checkEligibility(userId: string, productId: string): Promise<ReviewEligibility> {
  const listing = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, storeId: true, store: { select: { ownerId: true } } },
  });
  if (!listing) throw createError(404, 'Listing not found');

  if (listing.store?.ownerId === userId) {
    return { canReview: false, wouldBeVerified: false, reason: 'You cannot review your own store' };
  }

  const conversation = await prisma.conversation.findFirst({
    where: { listingId: productId, buyerId: userId },
    select: { id: true, vendorFirstReplyAt: true },
  });

  if (!conversation) {
    return {
      canReview: false,
      wouldBeVerified: false,
      reason: 'Message the seller about this item before reviewing it',
    };
  }

  return {
    canReview: true,
    wouldBeVerified: conversation.vendorFirstReplyAt !== null,
    conversationId: conversation.id,
  };
}

async function recomputeRatings(productId: string, storeId?: string | null) {
  const product = await prisma.review.aggregate({
    where: { productId, status: 'PUBLISHED' },
    _avg: { rating: true },
    _count: { rating: true },
  });

  await prisma.product.update({
    where: { id: productId },
    data: {
      avgRating: Math.round((product._avg.rating || 0) * 10) / 10,
      reviewCount: product._count.rating,
    },
  });

  if (!storeId) return;

  const store = await prisma.review.aggregate({
    where: { storeId, status: 'PUBLISHED' },
    _avg: { rating: true },
    _count: { rating: true },
  });

  await prisma.store.update({
    where: { id: storeId },
    data: {
      avgRating: Math.round((store._avg.rating || 0) * 10) / 10,
      reviewCount: store._count.rating,
    },
  });
}

export async function createReview(
  userId: string,
  productId: string,
  input: { rating: number; title?: string; comment: string },
) {
  const eligibility = await checkEligibility(userId, productId);
  if (!eligibility.canReview) throw createError(403, eligibility.reason!);

  const existing = await prisma.review.findFirst({ where: { productId, userId } });
  if (existing) throw createError(409, 'You have already reviewed this item — edit your review instead');

  const [listing, profile] = await Promise.all([
    prisma.product.findUnique({ where: { id: productId }, select: { storeId: true } }),
    prisma.userProfile.findUnique({
      where: { userId },
      select: { firstName: true, lastName: true },
    }),
  ]);
  if (!profile) throw createError(404, 'Complete your profile before reviewing');

  const review = await prisma.review.create({
    data: {
      productId,
      storeId: listing?.storeId,
      userId,
      userName: `${profile.firstName} ${profile.lastName}`.trim(),
      rating: input.rating,
      title: input.title,
      comment: input.comment,
      conversationId: eligibility.conversationId,
      isVerified: eligibility.wouldBeVerified,
    },
  });

  await recomputeRatings(productId, listing?.storeId);
  return review;
}

export async function updateReview(
  userId: string,
  reviewId: string,
  input: { rating?: number; title?: string | null; comment?: string },
) {
  const review = await prisma.review.findFirst({ where: { id: reviewId, userId } });
  if (!review) throw createError(404, 'Review not found');
  if (review.status === 'REMOVED') throw createError(403, 'This review was removed by an administrator');

  const updated = await prisma.review.update({
    where: { id: reviewId },
    data: {
      rating: input.rating,
      title: input.title,
      comment: input.comment,
      ...(input.comment && input.comment !== review.comment && review.vendorReply
        ? { vendorReply: null, vendorRepliedAt: null }
        : {}),
    },
  });

  if (input.rating != null) await recomputeRatings(review.productId, review.storeId);
  return updated;
}

export async function deleteReview(userId: string, reviewId: string) {
  const review = await prisma.review.findFirst({ where: { id: reviewId, userId } });
  if (!review) throw createError(404, 'Review not found');

  await prisma.review.delete({ where: { id: reviewId } });
  await recomputeRatings(review.productId, review.storeId);
}

export async function replyToReview(ownerId: string, reviewId: string, reply: string) {
  const review = await prisma.review.findUnique({
    where: { id: reviewId },
    include: { store: { select: { ownerId: true } } },
  });
  if (!review) throw createError(404, 'Review not found');
  if (review.store?.ownerId !== ownerId) throw createError(403, 'This review is not on your store');
  if (review.status === 'REMOVED') throw createError(403, 'This review was removed by an administrator');

  return prisma.review.update({
    where: { id: reviewId },
    data: { vendorReply: reply, vendorRepliedAt: new Date() },
  });
}

export async function deleteVendorReply(ownerId: string, reviewId: string) {
  const review = await prisma.review.findUnique({
    where: { id: reviewId },
    include: { store: { select: { ownerId: true } } },
  });
  if (!review) throw createError(404, 'Review not found');
  if (review.store?.ownerId !== ownerId) throw createError(403, 'This review is not on your store');

  return prisma.review.update({
    where: { id: reviewId },
    data: { vendorReply: null, vendorRepliedAt: null },
  });
}

const REVIEW_SELECT = {
  id: true,
  rating: true,
  title: true,
  comment: true,
  userName: true,
  userId: true,
  isVerified: true,
  vendorReply: true,
  vendorRepliedAt: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

async function distribution(where: Prisma.ReviewWhereInput) {
  const dist: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const groups = await prisma.review.groupBy({ by: ['rating'], where, _count: { rating: true } });
  for (const g of groups) dist[g.rating as 1 | 2 | 3 | 4 | 5] = g._count.rating;
  return dist;
}

export async function listProductReviews(
  productId: string,
  opts: { page: number; limit: number; verifiedOnly?: boolean },
) {
  const where: Prisma.ReviewWhereInput = {
    productId,
    status: PUBLIC_STATUSES,
    ...(opts.verifiedOnly ? { isVerified: true } : {}),
  };

  const [reviews, total, dist] = await Promise.all([
    prisma.review.findMany({
      where,
      select: REVIEW_SELECT,
      orderBy: [{ isVerified: 'desc' }, { createdAt: 'desc' }],
      skip: (opts.page - 1) * opts.limit,
      take: opts.limit,
    }),
    prisma.review.count({ where }),
    distribution({ productId, status: PUBLIC_STATUSES }),
  ]);

  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { avgRating: true, reviewCount: true },
  });

  return {
    reviews,
    total,
    summary: {
      averageRating: product?.avgRating ?? 0,
      reviewCount: product?.reviewCount ?? 0,
      distribution: dist,
      verifiedCount: await prisma.review.count({ where: { productId, isVerified: true, status: PUBLIC_STATUSES } }),
    },
  };
}

export async function listStoreReviews(
  storeId: string,
  opts: { page: number; limit: number; verifiedOnly?: boolean; unrepliedOnly?: boolean },
) {
  const where: Prisma.ReviewWhereInput = {
    storeId,
    status: PUBLIC_STATUSES,
    ...(opts.verifiedOnly ? { isVerified: true } : {}),
    ...(opts.unrepliedOnly
      ? { OR: [{ vendorReply: null }, { vendorReply: { isSet: false } }] }
      : {}),
  };

  const [reviews, total, dist] = await Promise.all([
    prisma.review.findMany({
      where,
      select: { ...REVIEW_SELECT, product: { select: { id: true, name: true, slug: true } } },
      orderBy: [{ isVerified: 'desc' }, { createdAt: 'desc' }],
      skip: (opts.page - 1) * opts.limit,
      take: opts.limit,
    }),
    prisma.review.count({ where }),
    distribution({ storeId, status: PUBLIC_STATUSES }),
  ]);

  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { avgRating: true, reviewCount: true, responseRate: true, avgResponseMins: true },
  });

  return {
    reviews,
    total,
    summary: {
      averageRating: store?.avgRating ?? 0,
      reviewCount: store?.reviewCount ?? 0,
      distribution: dist,
      responseRate: store?.responseRate ?? null,
      avgResponseMins: store?.avgResponseMins ?? null,
    },
  };
}

export async function setReviewStatus(
  reviewId: string,
  status: 'PUBLISHED' | 'FLAGGED' | 'REMOVED',
) {
  const review = await prisma.review.findUnique({ where: { id: reviewId } });
  if (!review) throw createError(404, 'Review not found');

  const updated = await prisma.review.update({ where: { id: reviewId }, data: { status } });
  await recomputeRatings(review.productId, review.storeId);
  return updated;
}

export async function getMyReviewForProduct(userId: string, productId: string) {
  return prisma.review.findFirst({ where: { productId, userId }, select: REVIEW_SELECT });
}
