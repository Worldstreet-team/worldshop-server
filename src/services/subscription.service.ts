import createError from 'http-errors';
import prisma from '../configs/prismaConfig';
import { globalLog as logger } from '../configs/loggerConfig';
import { chargeWalletUsd } from './payment/providers/wallet.provider';
import { recordCredit } from './store-credit.service';
import type { Subscription, SubscriptionPlan } from '../../generated/prisma';

export const DEFAULT_PLAN_CODE = process.env.DEFAULT_PLAN_CODE || 'standard';

function addDays(from: Date, days: number): Date {
  const out = new Date(from);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

export function addInterval(
  from: Date,
  plan: { intervalMonths: number | null; intervalDays: number },
): Date {
  if (!plan.intervalMonths) return addDays(from, plan.intervalDays);

  const out = new Date(from);
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + plan.intervalMonths);

  const daysInTarget = new Date(
    Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0),
  ).getUTCDate();
  out.setUTCDate(Math.min(day, daysInTarget));

  return out;
}

function buildChargeRef(storeId: string, periodStart: Date): string {
  return `sub_${storeId}_${periodStart.toISOString()}`;
}

export function attemptRef(chargeRef: string, attempt: number): string {
  return attempt === 0 ? chargeRef : `${chargeRef}#${attempt}`;
}

export function nextPeriodStart(
  subscription: { status: string; currentPeriodEnd: Date | null },
  plan: { intervalMonths: number | null; intervalDays: number },
  now: Date,
): Date {
  const end = subscription.currentPeriodEnd;
  if (!end) return now;
  if (end > now) return end;

  const renewing = subscription.status === 'ACTIVE' || subscription.status === 'GRACE';
  if (renewing && addInterval(end, plan) > now) return end;
  return now;
}

export async function getActivePlans(kind: 'STORE' | 'MALL' = 'STORE'): Promise<SubscriptionPlan[]> {
  return prisma.subscriptionPlan.findMany({
    where: { isActive: true, kind },
    orderBy: [{ sortOrder: 'asc' }, { amountMinor: 'asc' }],
  });
}

export async function getPlanByCode(
  code: string,
  kind: 'STORE' | 'MALL' = 'STORE',
): Promise<SubscriptionPlan> {
  const plan = await prisma.subscriptionPlan.findUnique({ where: { code } });
  if (!plan || !plan.isActive || plan.kind !== kind) {
    throw createError(404, `Subscription plan "${code}" is not available`);
  }
  return plan;
}

export async function createSubscription(storeId: string, planCode = DEFAULT_PLAN_CODE) {
  const plan = await getPlanByCode(planCode);

  return prisma.subscription.create({
    data: {
      storeId,
      planId: plan.id,
      status: 'PENDING_PAYMENT',
    },
  });
}

export async function getSubscriptionForStore(storeId: string) {
  return prisma.subscription.findUnique({
    where: { storeId },
    include: { plan: true, charges: { orderBy: { createdAt: 'desc' }, take: 12 } },
  });
}

export type ChargeOutcome =
  | { charged: true; alreadyPaid: boolean; periodEnd: Date }
  | { charged: false; code: string; message: string };

export async function chargeSubscription(
  storeId: string,
  opts: { allowPrepay?: boolean } = {},
): Promise<ChargeOutcome> {
  const subscription = await prisma.subscription.findUnique({
    where: { storeId },
    include: { plan: true, store: true },
  });

  if (!subscription) throw createError(404, 'This store has no subscription');

  if (subscription.store.status === 'SUSPENDED' || subscription.store.status === 'BANNED') {
    throw createError(403, 'This store has been suspended. Contact support.');
  }

  const reactivating = subscription.status === 'CANCELLED';

  const { plan, store } = subscription;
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
  const chargeRef = buildChargeRef(storeId, periodStart);

  const existing = await prisma.subscriptionCharge.findUnique({ where: { chargeRef } });
  if (existing?.status === 'PAID') {
    return { charged: true, alreadyPaid: true, periodEnd: existing.periodEnd };
  }

  const charge =
    existing ??
    (await prisma.subscriptionCharge.create({
      data: {
        subscriptionId: subscription.id,
        storeId,
        amountMinor: plan.amountMinor,
        currency: plan.currency,
        periodStart,
        periodEnd,
        chargeRef,
      },
    }));

  const amountMinor = charge.amountMinor;

  let attempt = charge.attempts;
  while (
    await prisma.storeCreditEntry.findUnique({
      where: { reference: `${attemptRef(chargeRef, attempt)}:reversal` },
    })
  ) {
    attempt += 1;
  }
  const ref = attemptRef(chargeRef, attempt);

  let creditMinor = 0;
  const priorDebit = await prisma.storeCreditEntry.findUnique({ where: { reference: ref } });
  if (priorDebit) {
    creditMinor = -priorDebit.amountMinor;
  } else {
    const available = Math.min(store.creditMinor, amountMinor);
    if (available > 0) {
      const moved = await recordCredit({
        storeId,
        type: 'SUBSCRIPTION_DEBIT',
        amountMinor: -available,
        reference: ref,
        note: `Subscription ${periodStart.toISOString().slice(0, 10)} → ${periodEnd.toISOString().slice(0, 10)}`,
      });
      creditMinor = -moved.amountMinor;
    }
  }
  const walletMinor = amountMinor - creditMinor;

  const result =
    walletMinor === 0
      ? ({ ok: true as const, walletRef: null, amountMinor: 0 })
      : await chargeWalletUsd({
          userId: store.ownerId,
          amountMinor: walletMinor,
          chargeRef,
          idempotencyRef: ref,
          description: `WorldShop subscription — ${store.name} (${plan.name})`,
          metadata: {
            storeId,
            storeSlug: store.slug,
            planCode: plan.code,
            creditMinor,
            periodStart: periodStart.toISOString(),
            periodEnd: periodEnd.toISOString(),
          },
        });

  if (!result.ok) {
    if (creditMinor > 0) {
      await recordCredit({
        storeId,
        type: 'REVERSAL',
        amountMinor: creditMinor,
        reference: `${ref}:reversal`,
        note: 'Wallet declined — credit returned',
      });
    }

    const wasActive = subscription.status === 'ACTIVE' || subscription.status === 'GRACE';
    const graceEndsAt = wasActive ? addDays(now, plan.graceDays) : null;

    await prisma.$transaction([
      prisma.subscriptionCharge.update({
        where: { id: charge.id },
        data: {
          status: 'FAILED',
          failureCode: result.code,
          failureReason: result.message,
          attempts: attempt + 1,
        },
      }),
      prisma.subscription.update({
        where: { id: subscription.id },
        data: wasActive
          ? { status: 'GRACE', graceEndsAt: subscription.graceEndsAt ?? graceEndsAt }
          : { status: 'PENDING_PAYMENT' },
      }),
      ...(wasActive && store.status === 'ACTIVE'
        ? [prisma.store.update({ where: { id: storeId }, data: { status: 'GRACE' } })]
        : []),
    ]);

    logger.warn('[Subscription] Charge failed', { storeId, chargeRef, code: result.code });
    return { charged: false, code: result.code, message: result.message };
  }

  await prisma.$transaction([
    prisma.subscriptionCharge.update({
      where: { id: charge.id },
      data: {
        status: 'PAID',
        walletRef: result.walletRef,
        creditMinor,
        walletMinor,
        chargedAt: new Date(),
      },
    }),
    prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        status: 'ACTIVE',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        graceEndsAt: null,
        ...(reactivating ? { autoRenew: true, cancelledAt: null } : {}),
      },
    }),
    prisma.store.updateMany({
      where: { id: storeId, status: { in: ['DRAFT', 'ACTIVE', 'GRACE', 'EXPIRED'] } },
      data: { status: 'ACTIVE' },
    }),
  ]);

  logger.info('[Subscription] Charged', {
    storeId,
    chargeRef,
    amountMinor,
    periodEnd: periodEnd.toISOString(),
  });

  return { charged: true, alreadyPaid: false, periodEnd };
}

export async function cancelSubscription(storeId: string) {
  const subscription = await prisma.subscription.findUnique({ where: { storeId } });
  if (!subscription) throw createError(404, 'This store has no subscription');

  return prisma.subscription.update({
    where: { id: subscription.id },
    data: { autoRenew: false, cancelledAt: new Date(), status: 'CANCELLED' },
  });
}

export async function resumeSubscription(storeId: string) {
  const subscription = await prisma.subscription.findUnique({ where: { storeId } });
  if (!subscription) throw createError(404, 'This store has no subscription');

  if (subscription.status !== 'CANCELLED') {
    if (subscription.autoRenew) return subscription;
    throw createError(409, 'Auto-renewal cannot be turned back on for this subscription');
  }
  if (!subscription.currentPeriodEnd || subscription.currentPeriodEnd <= new Date()) {
    throw createError(409, 'Your paid period has ended. Pay to reactivate your store.');
  }

  return prisma.subscription.update({
    where: { id: subscription.id },
    data: { status: 'ACTIVE', autoRenew: true, cancelledAt: null },
  });
}

export type SweepReport = {
  due: number;
  renewed: number;
  failed: number;
  lapsed: number;
};

export async function runRenewalSweep(): Promise<SweepReport> {
  const now = new Date();
  const report: SweepReport = { due: 0, renewed: 0, failed: 0, lapsed: 0 };

  const expired = await prisma.subscription.findMany({
    where: {
      OR: [
        { status: 'GRACE', graceEndsAt: { lte: now } },
        {
          status: 'CANCELLED',
          currentPeriodEnd: { lte: now },
          store: { is: { status: { in: ['ACTIVE', 'GRACE'] } } },
        },
        {
          status: 'ACTIVE',
          autoRenew: false,
          currentPeriodEnd: { lte: now },
          store: { is: { status: { in: ['ACTIVE', 'GRACE'] } } },
        },
      ],
    },
    select: { id: true, storeId: true, status: true },
  });

  for (const sub of expired) {
    await prisma.$transaction([
      ...(sub.status === 'GRACE' || sub.status === 'ACTIVE'
        ? [prisma.subscription.update({ where: { id: sub.id }, data: { status: 'LAPSED' } })]
        : []),
      prisma.store.updateMany({
        where: { id: sub.storeId, status: { in: ['DRAFT', 'ACTIVE', 'GRACE'] } },
        data: { status: 'EXPIRED' },
      }),
    ]);
    report.lapsed += 1;
  }
  if (expired.length) {
    logger.info('[Subscription] Stores expired after grace/cancellation', { count: expired.length });
  }

  const due = await prisma.subscription.findMany({
    where: {
      autoRenew: true,
      OR: [
        { status: 'ACTIVE', currentPeriodEnd: { lte: now } },
        { status: 'GRACE' },
      ],
    },
    select: { storeId: true },
  });

  report.due = due.length;

  for (const sub of due) {
    try {
      const outcome = await chargeSubscription(sub.storeId);
      if (outcome.charged) report.renewed += 1;
      else report.failed += 1;
    } catch (err) {
      report.failed += 1;
      logger.error('[Subscription] Renewal errored', {
        storeId: sub.storeId,
        error: (err as Error).message,
      });
    }
  }

  if (report.due || report.lapsed) {
    logger.info('[Subscription] Renewal sweep complete', report);
  }
  return report;
}

export function isVisibleStatus(status: string): boolean {
  return status === 'ACTIVE' || status === 'GRACE';
}

export type { Subscription };
