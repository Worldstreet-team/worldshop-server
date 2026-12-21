import createError from 'http-errors';
import prisma from '../configs/prismaConfig';
import { globalLog as logger } from '../configs/loggerConfig';
import { isVisibleStatus } from './subscription.service';
import { getWalletUsdBalance } from './payment/providers/wallet.provider';
import { signR2Key } from '../utils/signUrl';

const DAY_MS = 86_400_000;

export type DashboardAlert = {
  type: 'ACTIVATE' | 'RENEWAL_DUE' | 'PAYMENT_FAILED' | 'EXPIRED' | 'CANCELLED' | 'UNREAD' | 'DRAFTS' | 'UNREPLIED_REVIEWS' | 'SUSPENDED';
  severity: 'info' | 'warning' | 'critical';
  message: string;
};

function daysUntil(date: Date | null | undefined): number | null {
  if (!date) return null;
  return Math.ceil((date.getTime() - Date.now()) / DAY_MS);
}

export async function getDashboard(ownerId: string) {
  const store = await prisma.store.findFirst({
    where: { ownerId, kind: 'PERSONAL' },
    include: { subscription: { include: { plan: true } } },
  });
  if (!store) throw createError(404, 'You do not have a store yet');

  const subscription = store.subscription;

  const periodStart =
    subscription?.status === 'ACTIVE' && subscription.currentPeriodStart
      ? subscription.currentPeriodStart
      : new Date(Date.now() - 30 * DAY_MS);

  const [
    publishedCount,
    draftCount,
    hiddenCount,
    removedCount,
    unreadAgg,
    openThreads,
    threadsThisPeriod,
    unrepliedReviews,
    lastCharge,
    walletUsd,
  ] = await Promise.all([
    prisma.product.count({ where: { storeId: store.id, status: 'PUBLISHED' } }),
    prisma.product.count({ where: { storeId: store.id, status: 'DRAFT' } }),
    prisma.product.count({ where: { storeId: store.id, status: 'HIDDEN' } }),
    prisma.product.count({ where: { storeId: store.id, status: 'REMOVED' } }),

    prisma.conversation.aggregate({ where: { storeId: store.id }, _sum: { vendorUnread: true } }),
    prisma.conversation.count({ where: { storeId: store.id, status: 'OPEN' } }),
    prisma.conversation.count({ where: { storeId: store.id, createdAt: { gte: periodStart } } }),

    prisma.review.count({
      where: {
        storeId: store.id,
        status: { in: ['PUBLISHED', 'FLAGGED'] },
        OR: [{ vendorReply: null }, { vendorReply: { isSet: false } }],
      },
    }),

    prisma.subscriptionCharge.findFirst({
      where: { storeId: store.id },
      orderBy: { createdAt: 'desc' },
      select: {
        status: true, amountMinor: true, currency: true, creditMinor: true,
        walletMinor: true, chargedAt: true, failureCode: true, periodEnd: true,
      },
    }),

    getWalletUsdBalance(store.ownerId).catch((err) => {
      logger.warn('[Dashboard] Wallet balance unavailable', {
        storeId: store.id,
        error: (err as Error).message,
      });
      return null;
    }),
  ]);

  const unread = unreadAgg._sum.vendorUnread ?? 0;
  const daysRemaining = daysUntil(subscription?.currentPeriodEnd);
  const publiclyVisible = isVisibleStatus(store.status);

  const dueMinor = subscription
    ? Math.max(subscription.plan.amountMinor - Math.min(store.creditMinor, subscription.plan.amountMinor), 0)
    : 0;

  const alerts: DashboardAlert[] = [];

  if (store.status === 'BANNED' || store.status === 'SUSPENDED') {
    alerts.push({
      type: 'SUSPENDED',
      severity: 'critical',
      message:
        store.status === 'BANNED'
          ? 'This store has been banned. Contact support.'
          : 'This store is suspended and hidden from buyers. Contact support.',
    });
  } else if (subscription?.status === 'PENDING_PAYMENT') {
    alerts.push({
      type: 'ACTIVATE',
      severity: 'critical',
      message: 'Your store is not visible to buyers yet. Activate your subscription to go live.',
    });
  } else if (subscription?.status === 'GRACE') {
    alerts.push({
      type: 'PAYMENT_FAILED',
      severity: 'critical',
      message: `Your last payment failed. Top up your wallet — your store stays visible for ${daysUntil(subscription.graceEndsAt) ?? 0} more day(s).`,
    });
  } else if (subscription?.status === 'LAPSED') {
    alerts.push({
      type: 'EXPIRED',
      severity: 'critical',
      message: 'Your subscription lapsed and your listings are hidden. Pay to restore them — nothing was deleted.',
    });
  } else if (subscription?.status === 'CANCELLED') {
    alerts.push(
      daysRemaining !== null && daysRemaining > 0 && publiclyVisible
        ? {
            type: 'CANCELLED',
            severity: 'warning',
            message: `You cancelled auto-renewal. Your store stays visible for ${daysRemaining} more day(s), then goes offline.`,
          }
        : {
            type: 'EXPIRED',
            severity: 'critical',
            message: 'Your subscription was cancelled and your listings are hidden. Pay to reactivate them — nothing was deleted.',
          },
    );
  } else if (subscription?.status === 'ACTIVE' && daysRemaining !== null && daysRemaining <= 5) {
    alerts.push({
      type: 'RENEWAL_DUE',
      severity: 'warning',
      message:
        subscription.autoRenew
          ? `Renews in ${daysRemaining} day(s). Make sure your wallet has enough balance.`
          : `Auto-renewal is off — your store goes offline in ${daysRemaining} day(s).`,
    });
  }

  if (unread > 0) {
    alerts.push({
      type: 'UNREAD',
      severity: 'warning',
      message: `${unread} unread message(s). Replying quickly improves your response rate, which buyers can see.`,
    });
  }
  if (draftCount > 0) {
    alerts.push({
      type: 'DRAFTS',
      severity: 'info',
      message: `${draftCount} listing(s) still in draft and not visible to buyers.`,
    });
  }
  if (unrepliedReviews > 0) {
    alerts.push({
      type: 'UNREPLIED_REVIEWS',
      severity: 'info',
      message: `${unrepliedReviews} review(s) without a reply from you.`,
    });
  }

  return {
    store: {
      id: store.id,
      name: store.name,
      slug: store.slug,
      logo: store.logo ? await signR2Key(store.logo) : store.logo,
      status: store.status,
      verificationTier: store.verificationTier,
      publiclyVisible,
      country: store.country,
      state: store.state,
      city: store.city,
    },

    subscription: subscription
      ? {
          status: subscription.status,
          autoRenew: subscription.autoRenew,
          currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd,
          graceEndsAt: subscription.graceEndsAt,
          daysRemaining,
          plan: {
            code: subscription.plan.code,
            name: subscription.plan.name,
            amountMinor: subscription.plan.amountMinor,
            currency: subscription.plan.currency,
            intervalMonths: subscription.plan.intervalMonths,
            intervalDays: subscription.plan.intervalDays,
            listingLimit: subscription.plan.listingLimit,
          },
          creditMinor: store.creditMinor,
          lastCharge,
        }
      : null,

    listings: {
      published: publishedCount,
      draft: draftCount,
      hidden: hiddenCount,
      removed: removedCount,
      total: publishedCount + draftCount + hiddenCount + removedCount,
      limit: subscription?.plan.listingLimit ?? null,
    },

    wallet: walletUsd
      ? {
          currency: 'USD',
          availableMinor: walletUsd.availableMinor,
          lockedMinor: walletUsd.lockedMinor,
          dueMinor,
          sufficient: walletUsd.availableMinor >= dueMinor,
        }
      : null,

    inbox: { unread, openThreads },

    engagement: {
      since: periodStart,
      inquiriesThisPeriod: threadsThisPeriod,
      inquiriesAllTime: store.inquiryCount,
      views: store.viewCount,
      responseRate: store.responseRate,
      avgResponseMins: store.avgResponseMins,
    },

    reputation: {
      avgRating: store.avgRating,
      reviewCount: store.reviewCount,
      unrepliedReviews,
    },

    alerts,
  };
}
