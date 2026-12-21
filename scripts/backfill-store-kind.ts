import 'dotenv/config';
import dns from 'node:dns';
import prisma from '../src/configs/prismaConfig';

dns.setServers(['1.1.1.1', '8.8.8.8']);

const apply = process.argv.includes('--apply');

async function main() {
  console.log(apply ? 'APPLYING' : 'DRY RUN (re-run with --apply)', '\n');

  const total = await prisma.store.count();
  const unsetFilter = { kind: { $exists: false } };
  const pending = (await prisma.store.aggregateRaw({
    pipeline: [{ $match: unsetFilter }, { $count: 'n' }],
  })) as unknown as Array<{ n: number }>;
  const missing = pending[0]?.n ?? 0;
  console.log(`  ${total} store(s) total, ${missing} missing \`kind\``);

  if (!apply) {
    console.log(`\nWould backfill kind=PERSONAL on ${missing} store(s).`);
    return;
  }

  const result = (await prisma.$runCommandRaw({
    update: 'Store',
    updates: [
      { q: unsetFilter, u: { $set: { kind: 'PERSONAL' } }, multi: true },
    ],
  })) as { nModified?: number; n?: number };
  console.log(`\nBackfilled kind=PERSONAL on ${result.nModified ?? result.n ?? 0} store(s).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
