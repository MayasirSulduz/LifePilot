import { startWorker } from './lib/worker';

startWorker().catch((error) => {
  console.error('[worker] fatal', error);
  process.exit(1);
});
