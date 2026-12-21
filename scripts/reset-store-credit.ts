import 'dotenv/config';
import dns from 'node:dns';
import prisma from '../src/configs/prismaConfig';
import { recordCredit } from '../src/services/store-credit.service';

dns.setServers(['1.1.1.1', '8.8.8.8']);

const apply = process.argv.includes('--apply');
const NOTE =
  process.argv.find((a) => a.startsWith('--note='))?.split('=')[1] ??
  'Audit 2026-07-26: source balances were Flutterwave test-mode transactions, no real funds';

async function main() {
  console.log(apply ? 'APPLYING' : 'DRY RUN (re-run with --apply)', '\n');

  const stores = await prisma.store.findMany({
    where: { creditMinor: { not: 0 } },
    select: { id: true, name: true, creditMinor: true },
    orderBy: { creditMinor: 'desc' },
  });

  if (!stores.length) {
    console.log('Every store is already at zero credit.');
    return;
  }

  let totalMinor = 0;

  for (const store of stores) {
    console.log(
      `  ${store.name.slice(0, 30).padEnd(32)} $${(store.creditMinor / 100).toFixed(2).padStart(9)} → $0.00`,
    );
    totalMinor += store.creditMinor;

    if (!apply) continue;

    await recordCredit({
      storeId: store.id,
      type: 'REVERSAL',
      amountMinor: -store.creditMinor,
      reference: `credit-reset:${store.id}`,
      note: NOTE,
    });
  }

  console.log(
    `\n${apply ? 'Removed' : 'Would remove'} $${(totalMinor / 100).toFixed(2)} of credit across ${stores.length} store(s).`,
  );

  if (apply) {
    const remaining = await prisma.store.count({ where: { creditMinor: { not: 0 } } });
    console.log(`Stores still holding credit: ${remaining}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
