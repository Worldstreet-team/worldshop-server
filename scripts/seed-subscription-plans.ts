import 'dotenv/config';
import dns from 'node:dns';
import prisma from '../src/configs/prismaConfig';

dns.setServers(['1.1.1.1', '8.8.8.8']);

const apply = process.argv.includes('--apply');
const withFreeTier = process.argv.includes('--with-free-tier');

const PLANS = [
  {
    code: 'standard',
    name: 'Standard',
    amountMinor: 10000,
    currency: 'USD',
    intervalMonths: 1,
    intervalDays: 30,
    graceDays: 7,
    listingLimit: null as number | null,
    perks: [
      'Store visible in the marketplace',
      'Unlimited product listings',
      'Buyer messaging',
      'Store reviews and ratings',
      'Monthly inquiry analytics',
    ],
    sortOrder: 10,
  },
  {
    code: 'mall-standard',
    name: 'Mall',
    amountMinor: 30000,
    currency: 'USD',
    intervalMonths: 1,
    intervalDays: 30,
    graceDays: 7,
    listingLimit: null as number | null,
    kind: 'MALL',
    substoreLimit: 6,
    perks: [
      'Your own mall page in the marketplace',
      'Up to 6 stores, all covered by one subscription',
      'Featured products showcase (up to 12)',
      'Unlimited listings per store',
      'Buyer messaging and reviews for every store',
    ],
    sortOrder: 100,
  },
];

const FREE_PLAN = {
  code: 'free',
  name: 'Free',
  amountMinor: 0,
  currency: 'USD',
  intervalMonths: 1,
  intervalDays: 30,
  graceDays: 0,
  listingLimit: 5,
  perks: ['Store visible in the marketplace', 'Up to 5 listings', 'Buyer messaging'],
  sortOrder: 0,
};

async function main() {
  const plans = withFreeTier ? [FREE_PLAN, ...PLANS] : PLANS;

  console.log(apply ? 'APPLYING' : 'DRY RUN (re-run with --apply)', '\n');

  for (const plan of plans) {
    const existing = await prisma.subscriptionPlan.findUnique({ where: { code: plan.code } });
    const action = existing ? 'update' : 'create';
    const price = plan.amountMinor === 0 ? 'free' : `$${(plan.amountMinor / 100).toFixed(2)}`;

    const cycle = plan.intervalMonths ? `${plan.intervalMonths} month` : `${plan.intervalDays} days`;
    console.log(`  ${action.padEnd(6)} ${plan.code.padEnd(10)} ${price} / ${cycle}`);

    if (!apply) continue;

    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      create: plan,
      update: {
        name: plan.name,
        amountMinor: plan.amountMinor,
        intervalMonths: plan.intervalMonths,
        intervalDays: plan.intervalDays,
        graceDays: plan.graceDays,
        listingLimit: plan.listingLimit,
        kind: 'kind' in plan ? (plan.kind as string) : 'STORE',
        substoreLimit: 'substoreLimit' in plan ? (plan.substoreLimit as number | null) : null,
        perks: plan.perks,
        sortOrder: plan.sortOrder,
        isActive: true,
      },
    });
  }

  console.log(`\n${apply ? 'Seeded' : 'Would seed'} ${plans.length} plan(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
