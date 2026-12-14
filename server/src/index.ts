import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app';
import type { Ctx } from './context';
import { openDatabase } from './db/client';
import { loadEnv } from './env';
import { systemClock } from './lib/clock';
import { logger } from './lib/logger';
import { mailerFor } from './lib/mailer';
import { seedWords } from './seed/words';
import { runPushJobs } from './services/push-jobs';
import { sendReportAlerts } from './services/report-alerts';
import { expoPushSender } from './services/push-sender';
import { sharpNormalizer } from './services/images';
import { createQueue } from './services/queue';
import { autoSchedule } from './services/schedule';
import { localStorage } from './services/storage';
import { requeuePending } from './services/verification';
import { verifierFor } from './services/verifier';
import { APPLE_APP_ATTEST_ROOT_CA, googlePlayIntegrity } from './services/attestation';
import { translatorFor } from './services/word-translator';

const env = loadEnv();
// Relative folders in .env are relative to server/, wherever the process was started from.
const SERVER_ROOT = fileURLToPath(new URL('..', import.meta.url));
const dataDir = path.resolve(SERVER_ROOT, env.DATA_DIR);
const adminPanelDir = path.resolve(SERVER_ROOT, env.ADMIN_PANEL_DIR);

const database = await openDatabase({ databaseUrl: env.DATABASE_URL, dataDir });
await seedWords(database.db);

const ctx: Ctx = {
  db: database.db,
  env,
  clock: systemClock,
  storage: localStorage({
    dir: path.join(dataDir, 'uploads'),
    baseUrl: env.PUBLIC_BASE_URL,
    secret: env.FILE_URL_SECRET,
    now: () => systemClock.now(),
  }),
  images: sharpNormalizer(),
  verifier: verifierFor(env),
  attestation: {
    playIntegrity: env.PLAY_INTEGRITY_SA_JSON
      ? googlePlayIntegrity({ serviceAccountJsonBase64: env.PLAY_INTEGRITY_SA_JSON, packageName: env.ANDROID_PACKAGE })
      : null,
    appleRootPem: APPLE_APP_ATTEST_ROOT_CA,
  },
  queue: createQueue(2),
  push: expoPushSender(env.EXPO_ACCESS_TOKEN),
  translator: translatorFor(env),
  mailer: mailerFor(env),
};

if (!ctx.mailer && env.NODE_ENV === 'production') {
  logger.warn('report alert emails are off: set SMTP_URL, MAIL_FROM and REPORT_ALERT_TO');
}

const requeued = await requeuePending(ctx);

const server = createApp(ctx, { adminPanelDir }).listen(env.PORT, '0.0.0.0', () => {
  logger.info(
    {
      port: env.PORT,
      database: env.DATABASE_URL ? 'postgres' : `pglite (${path.join(dataDir, 'db')})`,
      verifier: env.ANTHROPIC_API_KEY ? `claude (${env.VERIFY_MODEL})` : 'stub (random ~60% pass; set ANTHROPIC_API_KEY)',
      devLogin: env.AUTH_DEV_LOGIN,
      attestation: env.ATTESTATION_MODE,
      adminPanel: env.ADMIN_TOKEN ? `${env.PUBLIC_BASE_URL}/admin-panel/` : 'off',
      requeuedPhotos: requeued,
    },
    `Eyes Peeled API on http://localhost:${env.PORT}`,
  );
});

let autoTimer: NodeJS.Timeout | undefined;
if (env.AUTO_SCHEDULE) {
  const run = () =>
    autoSchedule(ctx)
      .then((n) => n && logger.info({ slots: n }, 'auto-schedule planned next month'))
      .catch((err: unknown) => logger.error({ err }, 'auto-schedule failed'));
  void run();
  autoTimer = setInterval(run, 6 * 60 * 60 * 1000);
  autoTimer.unref();
}

// Every minute: the daily "new words" push, streak reminders, monthly results, push receipts, cleanup.
let pushTimer: NodeJS.Timeout | undefined;
if (env.PUSH_ENABLED) {
  const runPush = () => runPushJobs(ctx).catch((err: unknown) => logger.error({ err }, 'push jobs failed'));
  void runPush();
  pushTimer = setInterval(runPush, 60_000);
  pushTimer.unref();
}

// Every minute: email the admins about new reports and reports close to the 24-hour deadline.
let alertTimer: NodeJS.Timeout | undefined;
if (ctx.mailer) {
  let alerting = false;
  const runAlerts = () => {
    if (alerting) return;
    alerting = true;
    void sendReportAlerts(ctx).finally(() => (alerting = false));
  };
  runAlerts();
  alertTimer = setInterval(runAlerts, 60_000);
  alertTimer.unref();
}

let stopping = false;
const shutdown = (signal: string) => {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutting down');
  clearInterval(autoTimer);
  clearInterval(pushTimer);
  clearInterval(alertTimer);
  // Don't let a stuck connection or photo check hold `docker stop` until it SIGKILLs us;
  // pending photos are re-checked on the next start anyway.
  setTimeout(() => {
    logger.warn('shutdown timed out, exiting');
    process.exit(1);
  }, 10_000).unref();
  server.close(async () => {
    await ctx.queue.idle();
    await database.close();
    process.exit(0);
  });
  server.closeIdleConnections();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
