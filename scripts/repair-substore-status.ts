import 'dotenv/config';
import dns from 'node:dns';
import prisma from '../src/configs/prismaConfig';
import { reconcileSubstoreStatuses } from '../src/services/mall.service';

dns.setServers(['1.1.1.1', '8.8.8.8']);

const apply = process.argv.includes('--apply');

async function main() {
  console.log(apply ? 'APPLYING' : 'DRY RUN (re-run with --apply)', '\n');

  const { revealed, hidden } = await reconcileSubstoreStatuses({ dryRun: !apply });

  const verb = apply ? '' : 'Would ';
  console.log(`  ${verb}${apply ? 'Revealed' : 'reveal'} ${revealed} substore(s): EXPIRED → ACTIVE (mall is visible)`);
  console.log(`  ${verb}${apply ? 'Hid' : 'hide'} ${hidden} substore(s): ACTIVE/GRACE → EXPIRED (mall is not visible)`);

  if (!apply && (revealed || hidden)) {
    console.log('\nRe-run with --apply to write these changes.');
  }
  if (!revealed && !hidden) {
    console.log('\nNothing to repair — substore statuses already agree with their malls.');
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
