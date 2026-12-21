import { Request, Response, NextFunction } from 'express';
import createError from 'http-errors';
import catchAsync from '../utils/catchAsync';
import * as storeService from '../services/marketplace.store.service';
import * as subscriptionService from '../services/subscription.service';
import * as dashboardService from '../services/store.dashboard.service';
import * as listingService from '../services/listing.service';
import { storeQuerySchema } from '../validators/store.validator';

function requireUserId(req: Request): string {
  if (!req.user?.id) throw createError(401, 'Authentication required');
  return req.user.id;
}

export const create = catchAsync(async (req: Request, res: Response, _next: NextFunction) => {
  const store = await storeService.createStore(requireUserId(req), req.body);

  res.status(201).json({
    success: true,
    data: store,
    message: 'Store created. Activate your subscription to make it visible to buyers.',
  });
});

export const getMine = catchAsync(async (req: Request, res: Response) => {
  const store = await storeService.getMyStore(requireUserId(req));
  res.status(200).json({ success: true, data: store });
});

export const updateMine = catchAsync(async (req: Request, res: Response) => {
  const store = await storeService.updateStore(requireUserId(req), req.body);
  res.status(200).json({ success: true, data: store, message: 'Store updated' });
});

export const listPlans = catchAsync(async (_req: Request, res: Response) => {
  const plans = await subscriptionService.getActivePlans();
  res.status(200).json({ success: true, data: plans });
});

export const dashboard = catchAsync(async (req: Request, res: Response) => {
  const data = await dashboardService.getDashboard(requireUserId(req));
  res.status(200).json({ success: true, data });
});

export const getMySubscription = catchAsync(async (req: Request, res: Response) => {
  const store = await storeService.getMyStore(requireUserId(req));
  const subscription = await subscriptionService.getSubscriptionForStore(store.id);
  res.status(200).json({ success: true, data: subscription });
});

export const chargeMySubscription = catchAsync(async (req: Request, res: Response) => {
  const store = await storeService.getMyStore(requireUserId(req));
  const outcome = await subscriptionService.chargeSubscription(store.id);

  if (!outcome.charged) {
    const insufficient = outcome.code === 'INSUFFICIENT_BALANCE';
    res.status(insufficient ? 402 : 502).json({
      success: false,
      code: outcome.code,
      message: insufficient
        ? 'Not enough balance in your WorldStreet dollar wallet. Top up and try again.'
        : `Could not complete the charge: ${outcome.message}`,
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: { periodEnd: outcome.periodEnd, alreadyPaid: outcome.alreadyPaid },
    message: outcome.alreadyPaid
      ? 'This period is already paid for.'
      : 'Subscription active — your store is now visible to buyers.',
  });
});

export const cancelMySubscription = catchAsync(async (req: Request, res: Response) => {
  const store = await storeService.getMyStore(requireUserId(req));
  const subscription = await subscriptionService.cancelSubscription(store.id);

  res.status(200).json({
    success: true,
    data: subscription,
    message: 'Auto-renewal stopped. Your store stays visible until the end of the paid period.',
  });
});

export const resumeMySubscription = catchAsync(async (req: Request, res: Response) => {
  const store = await storeService.getMyStore(requireUserId(req));
  const subscription = await subscriptionService.resumeSubscription(store.id);

  res.status(200).json({
    success: true,
    data: subscription,
    message: 'Auto-renewal is back on. Your next payment is due at the end of this period.',
  });
});

export const listPublic = catchAsync(async (req: Request, res: Response) => {
  const query = storeQuerySchema.parse(req.query);
  const { stores, total } = await storeService.listPublicStores(query);

  res.status(200).json({
    success: true,
    data: stores,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  });
});

export const publicStoreListings = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const store = await storeService.getPublicStoreBySlug(String(req.params.slug));
  if (!store) return next(createError(404, 'Store not found'));

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

  const { listings, total } = await listingService.listStoreListings(store.id, {
    page,
    limit,
    categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
  });

  res.status(200).json({
    success: true,
    data: listings,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

export const getBySlug = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const store = await storeService.getPublicStoreBySlug(String(req.params.slug));
  if (!store) return next(createError(404, 'Store not found'));

  res.status(200).json({ success: true, data: store });
});
