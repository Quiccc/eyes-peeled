/**
 * Fill a server's database (the VPS, which only holds test data) with fake players around one real account:
 * friends, friend requests both ways, strangers on the global board, points spread over this game month
 * (with combos), and today's finds with photos for the feed.
 *
 * Unlike seed-dev.ts this runs against production, follows the 12:00 UTC game day, never creates the
 * target player, and never adds days to the word schedule. It refuses to run without --yes.
 *
 *   docker cp scripts/seed-vps.ts eyespeeled-api-1:/app/scripts/seed-vps.ts
 *   docker compose exec -T -w /app api node_modules/.bin/tsx scripts/seed-vps.ts quicc2 --yes
 *
 * Every seeded player is a `dev` user (nobody can sign in as one on production): remove them all with
 *   DELETE FROM users WHERE provider = 'dev';
 * Safe to run twice: existing players and relationships are kept, and only new players get finds.
 */
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { and, eq, gte, lte, sql } from 'drizzle-orm';
import sharp from 'sharp';

import type { Difficulty } from '@shared/types';

import { openDatabase } from '../src/db/client';
import { dailyWords, friendRequests, friendships, submissions, users, words, type UserRow } from '../src/db/schema';
import { loadEnv } from '../src/env';
import { dayStart, gameDate, monthStart, nextDayStart } from '../src/lib/time';
import { recomputeCombos } from '../src/services/combos';
import { pair } from '../src/services/relationships';
import { pointsFor } from '../src/services/scoring';
import { localStorage } from '../src/services/storage';

type Relation = 'friend' | 'incoming' | 'outgoing' | 'none';
type Player = {
  name: string;
  relation: Relation;
  /** Chance of finding each word on a given day: how high they land on the board. */
  activity: number;
  premium?: boolean;
  /** Give them a photo avatar instead of their initial. */
  photo?: string;
  /** Months since they joined. */
  joined: number;
};

const PLAYERS: Player[] = [
  { name: 'maya_k', relation: 'friend', activity: 0.9, premium: true, photo: '#B79A7A', joined: 8 },
  { name: 'jordan', relation: 'friend', activity: 0.6, photo: '#7E9BAE', joined: 5 },
  { name: 'sam', relation: 'friend', activity: 0.4, joined: 3 },
  { name: 'pip', relation: 'friend', activity: 0.15, joined: 1 },
  { name: 'riley', relation: 'incoming', activity: 0.7, joined: 4 },
  { name: 'kim', relation: 'incoming', activity: 0.5, photo: '#8FA38A', joined: 2 },
  { name: 'morgan', relation: 'outgoing', activity: 0.65, photo: '#A98A9B', joined: 6 },
  { name: 'lucky_lens', relation: 'none', activity: 0.95, premium: true, joined: 10 },
  { name: 'snapjack', relation: 'none', activity: 0.85, joined: 9 },
  { name: 'owl_eyes', relation: 'none', activity: 0.75, photo: '#7E9BAE', joined: 7 },
  { name: 'taylor', relation: 'none', activity: 0.55, premium: true, joined: 6 },
  { name: 'quinn_h', relation: 'none', activity: 0.45, joined: 4 },
  { name: 'bea', relation: 'none', activity: 0.35, photo: '#B79A7A', joined: 2 },
  { name: 'tomasz', relation: 'none', activity: 0.25, joined: 1 },
  { name: 'noor', relation: 'none', activity: 0.1, joined: 0 },
];

const TILE: Record<Difficulty, string> = { easy: '#2FB344', medium: '#2D9CDB', hard: '#F0524F', expert: '#9B5DE5' };

const SERVER_ROOT = fileURLToPath(new URL('..', import.meta.url));
const env = loadEnv();
const args = process.argv.slice(2);
const me = args.find((a) => !a.startsWith('--'));

if (!me) throw new Error('Name the player to seed around: seed-vps.ts <username> --yes');
if (!args.includes('--yes')) throw new Error('This writes to the database it finds. Add --yes to go ahead.');

const dataDir = path.resolve(SERVER_ROOT, env.DATA_DIR);
const database = await openDatabase({ databaseUrl: env.DATABASE_URL, dataDir });
const db = database.db;
const storage = localStorage({
  dir: path.join(dataDir, 'uploads'),
  baseUrl: env.PUBLIC_BASE_URL,
  secret: env.FILE_URL_SECRET,
  now: () => new Date(),
});

try {
  const [self] = await db.select().from(users).where(eq(users.username, me));
  if (!self) throw new Error(`No player named "${me}".`);

  const now = new Date();
  const today = gameDate(now);
  const slots = await monthSlots(now);
  if (!slots.length) throw new Error('No words are scheduled this month.');

  let created = 0;
  const skipped: string[] = [];
  for (const p of PLAYERS) {
    if (p.name === me) continue;
    const found = await ensureUser(p);
    if (!found) {
      skipped.push(p.name);
      continue;
    }
    if (found.isNew) {
      created++;
      await addFinds(found.user, p, slots, now, today);
    }
    await relate(self.id, found.user.id, p.relation);
  }
  await numberFinders(slots.map((s) => s.id));

  const seeded = PLAYERS.filter((p) => p.name !== me && !skipped.includes(p.name));
  const by = (r: Relation) => seeded.filter((p) => p.relation === r).map((p) => p.name).join(', ');
  console.log(`Seeded ${created} new players (${seeded.length - created} already existed) around "${me}".`);
  console.log(`  game days: ${slots[0]!.date} .. ${today} (${new Set(slots.map((s) => s.date)).size} days)`);
  console.log(`  friends:          ${by('friend')}`);
  console.log(`  asked ${me}:      ${by('incoming')}`);
  console.log(`  ${me} asked:      ${by('outgoing')}`);
  console.log(`  strangers:        ${by('none')}`);
  if (skipped.length) console.log(`  skipped (username taken by a real player): ${skipped.join(', ')}`);
} finally {
  await database.close();
}

// ---- helpers ----------------------------------------------------------------

type Slot = { id: string; date: string; difficulty: Difficulty; label: string };

/** The words already scheduled from the start of this game month up to today's game day. */
async function monthSlots(now: Date): Promise<Slot[]> {
  return db
    .select({ id: dailyWords.id, date: dailyWords.date, difficulty: dailyWords.difficulty, label: words.label })
    .from(dailyWords)
    .innerJoin(words, eq(words.id, dailyWords.wordId))
    // Seeded players play in wave 12 (days starting 12:00 UTC).
    .where(and(eq(dailyWords.wave, 12), gte(dailyWords.date, gameDate(monthStart(now))), lte(dailyWords.date, gameDate(now))));
}

/** The seeded player, made if missing; null when a real player already has that username. */
async function ensureUser(p: Player): Promise<{ user: UserRow; isNew: boolean } | null> {
  const [existing] = await db.select().from(users).where(eq(users.username, p.name));
  if (existing) return existing.provider === 'dev' ? { user: existing, isNew: false } : null;

  const joined = new Date();
  joined.setUTCMonth(joined.getUTCMonth() - p.joined);
  const [user] = await db
    .insert(users)
    .values({
      provider: 'dev',
      providerSub: p.name,
      username: p.name,
      displayName: p.name,
      isPremium: !!p.premium,
      createdAt: joined,
    })
    .returning();
  if (!p.photo) return { user: user!, isNew: true };

  const key = `${user!.id}/avatar-${randomUUID()}.jpg`;
  await storage.put(key, await avatarJpeg(p.photo, p.name));
  const [withAvatar] = await db.update(users).set({ avatarKey: key }).where(eq(users.id, user!.id)).returning();
  return { user: withAvatar!, isNew: true };
}

/** Valid finds on random days so far this month; today's get a photo so they show in the feed. */
async function addFinds(user: UserRow, p: Player, slots: Slot[], now: Date, today: string) {
  const random = seeded(user.username ?? user.id);
  const days = new Set<string>();
  for (const slot of slots) {
    if (slot.difficulty === 'expert' && !p.premium) continue;
    if (random() > p.activity) continue;
    const start = dayStart(new Date(`${slot.date}T12:00:00Z`)).getTime();
    const latest = slot.date === today ? now.getTime() - 60_000 : nextDayStart(new Date(start)).getTime() - 1_000;
    if (latest <= start) continue;
    // Busy players find words early in the day, which is worth more.
    const receivedAt = new Date(start + (latest - start) * Math.min(1, random() * (1.2 - p.activity)));
    const id = randomUUID();
    let imageKey: string | null = null;
    if (slot.date === today) {
      imageKey = `${user.id}/${id}.jpg`;
      await storage.put(imageKey, await findJpeg(slot.label, slot.difficulty, user.username ?? ''));
    }
    await db.insert(submissions).values({
      id,
      userId: user.id,
      dailyWordId: slot.id,
      status: 'valid',
      points: pointsFor(slot.difficulty, receivedAt),
      confidence: 0.9,
      imageKey,
      imageSha256: createHash('sha256').update(id).digest('hex'),
      receivedAt,
      decidedAt: new Date(receivedAt.getTime() + 4_000),
    });
    days.add(slot.date);
  }
  for (const date of days) await db.transaction((tx) => recomputeCombos(tx, user.id, date));
}

async function relate(meId: string, otherId: string, relation: Relation) {
  if (relation === 'friend') {
    await db.insert(friendships).values(pair(meId, otherId)).onConflictDoNothing();
  } else if (relation === 'incoming' || relation === 'outgoing') {
    const { userA, userB } = pair(meId, otherId);
    const [friends] = await db
      .select()
      .from(friendships)
      .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)));
    if (friends) return; // they became friends since the last seed; leave it
    const [fromId, toId] = relation === 'incoming' ? [otherId, meId] : [meId, otherId];
    await db.insert(friendRequests).values({ fromId, toId }).onConflictDoNothing();
  }
}

/** Finder numbers ("28th finder") follow the order photos arrived, per word. */
async function numberFinders(ids: string[]) {
  if (!ids.length) return;
  await db.execute(sql`
    UPDATE submissions s SET rank = r.n
    FROM (
      SELECT id, row_number() OVER (PARTITION BY daily_word_id ORDER BY received_at) AS n
      FROM submissions WHERE status = 'valid' AND daily_word_id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
    ) r
    WHERE s.id = r.id`);
}

/** A coloured card with the word on it, standing in for a real photo (4:3, like the camera). */
async function findJpeg(label: string, difficulty: Difficulty, by: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
    <rect width="800" height="600" fill="${TILE[difficulty]}"/>
    <circle cx="640" cy="140" r="90" fill="#FFFFFF" opacity="0.18"/>
    <text x="400" y="320" font-family="sans-serif" font-size="72" font-weight="900" fill="#FFFFFF" text-anchor="middle">${escapeXml(label.toUpperCase())}</text>
    <text x="400" y="390" font-family="sans-serif" font-size="32" fill="#FFFFFF" opacity="0.85" text-anchor="middle">found by ${escapeXml(by)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
}

async function avatarJpeg(color: string, name: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
    <rect width="256" height="256" fill="${color}"/>
    <circle cx="128" cy="104" r="46" fill="#FFFFFF" opacity="0.8"/>
    <path d="M44 256a84 78 0 0 1 168 0z" fill="#FFFFFF" opacity="0.8"/>
    <text x="230" y="40" font-family="sans-serif" font-size="28" font-weight="900" fill="#FFFFFF" text-anchor="end">${escapeXml(name.charAt(0).toUpperCase())}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

function escapeXml(s: string) {
  return s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Same numbers for the same player on every run, so a reseed after a wipe looks the same. */
function seeded(key: string) {
  let h = createHash('sha256').update(key).digest().readUInt32LE(0) || 1;
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) / 4_294_967_296;
  };
}
