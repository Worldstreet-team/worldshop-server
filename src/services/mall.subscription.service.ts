import createError from 'http-errors';
import prisma from '../configs/prismaConfig';
import { globalLog as logger } from '../configs/loggerConfig';
import { chargeWalletUsd } from './payment/providers/wallet.provider';
import { addInterval, attemptRef, getPlanByCode, nextPeriodStart } from './subscription.service';
import type { Prisma } from '../../generated/prisma';

export const DEFAULT_MALL_PLAN_CODE = process.env.DEFAULT_MALL_PLAN_CODE || 'mall-standard';

function addDays(from: Date, days: number): Date {
  const out = new Date(from);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

function buildChargeRef(mallId: string, periodStart: Date): string {
  return `mallsub_${mallId}_${periodStart.toISOString()}`;
}

function cascadeSubstores(
  mallId: string,
  from: ('ACTIVE' | 'GRACE' | 'EXPIRED')[],
  to: 'ACTIVE' | 'GRACE' | 'EXPIRED',
): Prisma.PrismaPromise<Prisma.BatchPayload> {
  return prisma.store.updateMany({
    where: { mallId, kind: 'MALL_SUBSTORE', status: { in: from } },
    data: { status: to },
  });
}

export async function createMallSubscription(mallId: string, planCode = DEFAULT_MALL_PLAN_CODE) {
  const plan = await getPlanByCode(planCode, 'MALL');

  return prisma.mallSubscription.create({
    data: {
      mallId,
      planId: plan.id,
      status: 'PENDING_PAYMENT',
    },
  });
}

export async function getSubscriptionForMall(mallId: string) {
  return prisma.mallSubscription.findUnique({
    where: { mallId },
    include: { plan: true, charges: { orderBy: { createdAt: 'desc' }, take: 12 } },
  });
}

export type MallChargeOutcome =
  | { charged: true; alreadyPaid: boolean; periodEnd: Date }
  | { charged: false; code: string; message: string };

export async function chargeMallSubscription(
  mallId: string,
  opts: { allowPrepay?: boolean } = {},
): Promise<MallChargeOutcome> {
  const subscription = await prisma.mallSubscription.findUnique({
    where: { mallId },
    include: { plan: true, mall: true },
  });

  if (!subscription) throw createError(404, 'This mall has no subscription');

  if (subscription.mall.status === 'SUSPENDED' || subscription.mall.status === 'BANNED') {
    throw createError(403, 'This mall has been suspended. Contact support.');
  }

  const reactivating = subscription.status === 'CANCELLED';

  const { plan, mall } = subscription;
  const now = new Date();

  if (
    !opts.allowPrepay &&
    subscription.status === 'ACTIVE' &&
    subscription.currentPeriodEnd &&
    subscription.currentPeriodEnd > now
  ) {
    return { charged: true, alreadyPaid: true, periodEnd: subscription.currentPeriodEnd };
  }

  const periodStart = nextPeriodStart(subscription, plan, now);
  const periodEnd = addInterval(periodStart, plan);
  const chargeRef = buildChargeRef(mallId, periodStart);

  const existing = await prisma.mallSubscriptionCharge.findUnique({ where: { chargeRef } });
  if (existing?.status === 'PAID') {
    return { charged: true, alreadyPaid: true, periodEnd: existing.periodEnd };
  }

  const charge =
    existing ??
    (await prisma.mallSubscriptionCharge.create({
      data: {
        subscriptionId: subscription.id,
        mallId,
        amountMinor: plan.amountMinor,
        currency: plan.currency,
        periodStart,
        periodEnd,
        chargeRef,
      },
    }));

  const amountMinor = charge.amountMinor;
  const attempt = charge.attempts;

  const result = await chargeWalletUsd({
    userId: mall.ownerId,
    amountMinor,
    chargeRef,
    idempotencyRef: attemptRef(chargeRef, attempt),
    description: `WorldShop mall subscription — ${mall.name} (${plan.name})`,
    metadata: {
      mallId,
      mallSlug: mall.slug,
      planCode: plan.code,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
    },
  });

  if (!result.ok) {
    const wasActive = subscription.status === 'ACTIVE' || subscription.status === 'GRACE';
    const graceEndsAt = wasActive ? addDays(now, plan.graceDays) : null;

    await prisma.$transaction([
      prisma.mallSubscriptionCharge.update({
        where: { id: charge.id },
        data: {
          status: 'FAILED',
          failureCode: result.code,
          failureReason: result.message,
          attempts: attempt + 1,
        },
      }),
      prisma.mallSubscription.update({
        where: { id: subscription.id },
        data: wasActive
          ? { status: 'GRACE', graceEndsAt: subscription.graceEndsAt ?? graceEndsAt }
          : { status: 'PENDING_PAYMENT' },
      }),
      ...(wasActive && mall.status === 'ACTIVE'
        ? [
            prisma.mall.update({ where: { id: mallId }, data: { status: 'GRACE' } }),
            cascadeSubstores(mallId, ['ACTIVE'], 'GRACE'),
          ]
        : []),
    ]);

    logger.warn('[MallSubscription] Charge failed', { mallId, chargeRef, code: result.code });
    return { charged: false, code: result.code, message: result.message };
  }

  await prisma.$transaction([
    prisma.mallSubscriptionCharge.update({
      where: { id: charge.id },
      data: {
        status: 'PAID',
        walletRef: result.walletRef,
        walletMinor: amountMinor,
        chargedAt: new Date(),
      },
    }),
    prisma.mallSubscription.update({
      where: { id: subscription.id },
      data: {
        status: 'ACTIVE',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        graceEndsAt: null,
        ...(reactivating ? { autoRenew: true, cancelledAt: null } : {}),
      },
    }),
    prisma.mall.updateMany({
      where: { id: mallId, status: { in: ['DRAFT', 'ACTIVE', 'GRACE', 'EXPIRED'] } },
      data: { status: 'ACTIVE' },
    }),
    cascadeSubstores(mallId, ['GRACE', 'EXPIRED'], 'ACTIVE'),
  ]);

  logger.info('[MallSubscription] Charged', {
    mallId,
    chargeRef,
    amountMinor,
    periodEnd: periodEnd.toISOString(),
  });

  return { charged: true, alreadyPaid: false, periodEnd };
}

export async function cancelMallSubscription(mallId: string) {
  const subscription = await prisma.mallSubscription.findUnique({ where: { mallId } });
  if (!subscription) throw createError(404, 'This mall has no subscription');

  return prisma.mallSubscription.update({
    where: { id: subscription.id },
    data: { autoRenew: false, cancelledAt: new Date(), status: 'CANCELLED' },
  });
}

export async function resumeMallSubscription(mallId: string) {
  const subscription = await prisma.mallSubscription.findUnique({ where: { mallId } });
  if (!subscription) throw createError(404, 'This mall has no subscription');

  if (subscription.status !== 'CANCELLED') {
    if (subscription.autoRenew) return subscription;
    throw createError(409, 'Auto-renewal cannot be turned back on for this subscription');
  }
  if (!subscription.currentPeriodEnd || subscription.currentPeriodEnd <= new Date()) {
    throw createError(409, 'Your paid period has ended. Pay to reactivate your mall.');
  }

  return prisma.mallSubscription.update({
    where: { id: subscription.id },
    data: { status: 'ACTIVE', autoRenew: true, cancelledAt: null },
  });
}

export type MallSweepReport = {
  due: number;
  renewed: number;
  failed: number;
  lapsed: number;
};

export async function runMallRenewalSweep(): Promise<MallSweepReport> {
  const now = new Date();
  const report: MallSweepReport = { due: 0, renewed: 0, failed: 0, lapsed: 0 };

  const expired = await prisma.mallSubscription.findMany({
    where: {
      OR: [
        { status: 'GRACE', graceEndsAt: { lte: now } },
        {
          status: 'CANCELLED',
          currentPeriodEnd: { lte: now },
          mall: { is: { status: { in: ['ACTIVE', 'GRACE'] } } },
        },
        {
          status: 'ACTIVE',
          autoRenew: false,
          currentPeriodEnd: { lte: now },
          mall: { is: { status: { in: ['ACTIVE', 'GRACE'] } } },
        },
      ],
    },
    select: { id: true, mallId: true, status: true },
  });

  for (const sub of expired) {
    await prisma.$transaction([
      ...(sub.status === 'GRACE' || sub.status === 'ACTIVE'
        ? [prisma.mallSubscription.update({ where: { id: sub.id }, data: { status: 'LAPSED' } })]
        : []),
      prisma.mall.updateMany({
        where: { id: sub.mallId, status: { in: ['DRAFT', 'ACTIVE', 'GRACE'] } },
        data: { status: 'EXPIRED' },
      }),
      cascadeSubstores(sub.mallId, ['ACTIVE', 'GRACE'], 'EXPIRED'),
    ]);
    report.lapsed += 1;
  }
  if (expired.length) {
    logger.info('[MallSubscription] Malls expired after grace/cancellation', { count: expired.length });
  }

  const due = await prisma.mallSubscription.findMany({
    where: {
      autoRenew: true,
      OR: [
        { status: 'ACTIVE', currentPeriodEnd: { lte: now } },
        { status: 'GRACE' },
      ],
    },
    select: { mallId: true },
  });

  report.due = due.length;

  for (const sub of due) {
    try {
      const outcome = await chargeMallSubscription(sub.mallId);
      if (outcome.charged) report.renewed += 1;
      else report.failed += 1;
    } catch (err) {
      report.failed += 1;
      logger.error('[MallSubscription] Renewal errored', {
        mallId: sub.mallId,
        error: (err as Error).message,
      });
    }
  }

  if (report.due || report.lapsed) {
    logger.info('[MallSubscription] Renewal sweep complete', report);
  }
  return report;
}
