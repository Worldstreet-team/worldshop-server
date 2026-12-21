import { Request, Response, NextFunction } from 'express';
import createError from 'http-errors';
import catchAsync from '../utils/catchAsync';
import prisma from '../configs/prismaConfig';
import * as reviewService from '../services/marketplace.review.service';
import { reviewQuerySchema, reviewStatusSchema } from '../validators/marketplace.review.validator';

function userId(req: Request): string {
  if (!req.user?.id) throw createError(401, 'Authentication required');
  return req.user.id;
}

export const listForListing = catchAsync(async (req: Request, res: Response) => {
  const query = reviewQuerySchema.parse(req.query);
  const { reviews, total, summary } = await reviewService.listProductReviews(
    String(req.params.id),
    query,
  );

  res.status(200).json({
    success: true,
    data: reviews,
    meta: summary,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});

export const eligibility = catchAsync(async (req: Request, res: Response) => {
  const result = await reviewService.checkEligibility(userId(req), String(req.params.id));
  res.status(200).json({ success: true, data: result });
});

export const mine = catchAsync(async (req: Request, res: Response) => {
  const review = await reviewService.getMyReviewForProduct(userId(req), String(req.params.id));
  res.status(200).json({ success: true, data: review });
});

export const create = catchAsync(async (req: Request, res: Response) => {
  const review = await reviewService.createReview(userId(req), String(req.params.id), req.body);

  res.status(201).json({
    success: true,
    data: review,
    message: review.isVerified
      ? 'Review posted.'
      : 'Review posted. It will show as verified once the seller has replied to your message.',
  });
});

export const update = catchAsync(async (req: Request, res: Response) => {
  const review = await reviewService.updateReview(userId(req), String(req.params.id), req.body);
  res.status(200).json({ success: true, data: review, message: 'Review updated' });
});

export const remove = catchAsync(async (req: Request, res: Response) => {
  await reviewService.deleteReview(userId(req), String(req.params.id));
  res.status(200).json({ success: true, message: 'Review deleted' });
});

export const reply = catchAsync(async (req: Request, res: Response) => {
  const review = await reviewService.replyToReview(userId(req), String(req.params.id), req.body.reply);
  res.status(200).json({ success: true, data: review, message: 'Reply posted' });
});

export const removeReply = catchAsync(async (req: Request, res: Response) => {
  const review = await reviewService.deleteVendorReply(userId(req), String(req.params.id));
  res.status(200).json({ success: true, data: review, message: 'Reply removed' });
});

export const listForStore = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const store = await prisma.store.findUnique({
    where: { slug: String(req.params.slug) },
    select: { id: true, status: true },
  });
  if (!store || !['ACTIVE', 'GRACE'].includes(store.status)) {
    return next(createError(404, 'Store not found'));
  }

  const query = reviewQuerySchema.parse(req.query);
  const { reviews, total, summary } = await reviewService.listStoreReviews(store.id, query);

  res.status(200).json({
    success: true,
    data: reviews,
    meta: summary,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});

export const listMine = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const storeId = req.store?.id;
  if (!storeId) return next(createError(403, 'Create a store first'));

  const query = reviewQuerySchema.parse(req.query);
  const unrepliedOnly = req.query.unrepliedOnly === 'true';

  const { reviews, total, summary } = await reviewService.listStoreReviews(storeId, {
    ...query,
    unrepliedOnly,
  });

  res.status(200).json({
    success: true,
    data: reviews,
    meta: summary,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});

export const setStatus = catchAsync(async (req: Request, res: Response) => {
  const { status } = reviewStatusSchema.parse(req.body);
  const review = await reviewService.setReviewStatus(String(req.params.id), status);

  res.status(200).json({
    success: true,
    data: review,
    message: `Review marked ${status.toLowerCase()}.`,
  });
});
