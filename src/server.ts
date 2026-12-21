import { createServer, Server as HttpServer } from 'http';
import app from './app';

import { PORT } from './configs/envConfig';
import { globalLog } from './configs/loggerConfig';
import { runRenewalSweep } from './services/subscription.service';
import { runMallRenewalSweep } from './services/mall.subscription.service';
import { reconcileSubstoreStatuses } from './services/mall.service';

const DEFAULT_PORT = Number(PORT) || 3000;

const httpServer: HttpServer = createServer(app);

httpServer.listen(DEFAULT_PORT, () => {
  console.log(`Server listening on 'http://localhost:${DEFAULT_PORT}'`);
});

const RENEWAL_SWEEP_MS = Number(process.env.RENEWAL_SWEEP_MINUTES || 60) * 60 * 1000;

function reconcileSubstores(): Promise<void> {
  return reconcileSubstoreStatuses()
    .then(({ revealed, hidden }) => {
      if (revealed || hidden) {
        globalLog.info('[Mall] Substore statuses reconciled', { revealed, hidden });
      }
    })
    .catch((err) => {
      globalLog.error('[Mall] Substore reconciliation failed', {
        error: (err as Error).message,
      });
    });
}

reconcileSubstores();

function runSweeps(): void {
  runMallRenewalSweep()
    .catch((err) => {
      globalLog.error('[MallSubscription] Renewal sweep failed', {
        error: (err as Error).message,
      });
    })
    .finally(() => reconcileSubstores())
    .finally(() => {
      runRenewalSweep().catch((err) => {
        globalLog.error('[Subscription] Renewal sweep failed', {
          error: (err as Error).message,
        });
      });
    });
}

const BOOT_SWEEP_DELAY_MS = 30 * 1000;
setTimeout(runSweeps, BOOT_SWEEP_DELAY_MS);
setInterval(runSweeps, RENEWAL_SWEEP_MS);
