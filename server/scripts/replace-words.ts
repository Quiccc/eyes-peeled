/**
 * Replace the live words with WORD_POOL (src/seed/words.ts): retire every other word and plan the given months
 * again. Deploy the new pool first; starting the server adds the words. Without --yes it only shows what would
 * change. Refuses once any region has started the first month.
 *
 *   docker cp scripts/replace-words.ts eyespeeled-api-1:/app/scripts/replace-words.ts
 *   docker compose exec -T -w /app api node_modules/.bin/tsx scripts/replace-words.ts 2027-01 2027-02 2027-03
 *
 *   --reviewer-week             easy words findable indoors in the first week, for App Store reviewers
 *   --overwrite-translations    use the seed's translations where the stored ones differ
 *   --yes                       really do it
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase } from '../src/db/client';
import { loadEnv } from '../src/env';
import { replaceWords } from '../src/services/replace-words';

const env = loadEnv();
const args = process.argv.slice(2);
const FLAGS = ['--reviewer-week', '--overwrite-translations', '--yes'];
const months = args.filter((a) => !a.startsWith('--')).sort();
const unknown = args.filter((a) => a.startsWith('--') && !FLAGS.includes(a));
if (unknown.length) throw new Error(`Unknown option: ${unknown.join(', ')}`);
if (!months.length || months.some((m) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(m))) throw new Error('Name the months to plan again, e.g. 2027-01 2027-02');

const dryRun = !args.includes('--yes');
const database = await openDatabase({
  databaseUrl: env.DATABASE_URL,
  dataDir: path.resolve(fileURLToPath(new URL('..', import.meta.url)), env.DATA_DIR),
});
try {
  const overwriteTranslations = args.includes('--overwrite-translations');
  const r = await replaceWords(
    { db: database.db, clock: { now: () => new Date() } },
    { months, reviewerWeek: args.includes('--reviewer-week'), overwriteTranslations, dryRun },
  );
  console.log(dryRun ? 'DRY RUN, nothing was changed. This would:' : 'Done:');
  console.log(`  enable ${r.enabled} words, retire ${r.retired.length}: ${r.retired.join(', ')}`);
  console.log(`  plan ${r.planned} places in ${months.join(', ')}`);
  console.log(`  stored translations that differ from the seed (${overwriteTranslations ? 'overwritten' : 'kept'}): ${r.translationDiffs.length}`);
  for (const d of r.translationDiffs) console.log(`    ${d.label} [${d.locale}]  stored: ${d.stored}  seed: ${d.seed}`);
} finally {
  await database.close();
}
