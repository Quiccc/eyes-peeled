import { addDays, daysInMonth } from '../lib/time';

/**
 * Release waves. Players get their words around local noon: each player belongs to the wave whose game day
 * starts closest after 11:00 in their standard time (11:00–12:59, so 12:00–13:59 in summer time). A wave is
 * named by the UTC hour its day starts at (see lib/time.ts): every second hour, -2 (UTC+13/+14) to 24
 * (UTC-12). The standard offset is used so a daylight saving change never moves anyone to another wave.
 *
 * Each wave gets different words on the same date. A month's word groups (one per slot, slot = day of month
 * in wave 12) are planned ahead in month_groups; every wave plays every slot once a month, in a rotated order
 * (slotFor), so a group seen in one time zone comes to the others days later, never on the same day.
 */
export const WAVES = Array.from({ length: 14 }, (_, i) => i * 2 - 2);

/**
 * What the admin panel calls each wave, east to west (the order of WAVES): the standard UTC offsets whose players
 * it holds (see waveForZone) and a few well-known places there.
 */
export const WAVE_REGIONS: readonly { wave: number; utc: string; places: string }[] = [
  { wave: -2, utc: 'UTC+13/+14', places: 'Tonga, Samoa, Kiribati' },
  { wave: 0, utc: 'UTC+11/+12', places: 'New Zealand, Fiji' },
  { wave: 2, utc: 'UTC+9/+10', places: 'Japan, Korea, East Australia' },
  { wave: 4, utc: 'UTC+7/+8', places: 'China, Southeast Asia, West Australia' },
  { wave: 6, utc: 'UTC+5/+6', places: 'India, Pakistan, Bangladesh' },
  { wave: 8, utc: 'UTC+3/+4', places: 'Turkey, Gulf, Moscow, East Africa' },
  { wave: 10, utc: 'UTC+1/+2', places: 'Central Europe, South Africa, Egypt' },
  { wave: 12, utc: 'UTC−1/0', places: 'UK, Portugal, West Africa' },
  { wave: 14, utc: 'UTC−3/−2', places: 'Brazil, Argentina' },
  { wave: 16, utc: 'UTC−5/−4', places: 'US East, Colombia, Caribbean' },
  { wave: 18, utc: 'UTC−7/−6', places: 'US Central & Mountain, Mexico' },
  { wave: 20, utc: 'UTC−9/−8', places: 'US Pacific, Alaska' },
  { wave: 22, utc: 'UTC−11/−10', places: 'Hawaii' },
  { wave: 24, utc: 'UTC−12', places: 'No populated places' },
];

/** When `wave`'s game day starts, e.g. "10:00 UTC" (wave -2 starts the evening before: "22:00 UTC"). */
export const waveStartUtc = (wave: number) => `${String(((wave % 24) + 24) % 24).padStart(2, '0')}:00 UTC`;

/** A wave as the admin panel describes it. */
export const waveInfo = (r: (typeof WAVE_REGIONS)[number]) => ({ ...r, startsUtc: waveStartUtc(r.wave) });

export const isWave = (n: unknown): n is number => typeof n === 'number' && WAVES.includes(n);

/** Minutes east of UTC of `timeZone` at `at` (e.g. 330 for Asia/Kolkata). Null for an unknown zone. */
export function zoneOffsetMinutes(timeZone: string, at: Date): number | null {
  let name: string | undefined;
  try {
    name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value;
  } catch {
    return null;
  }
  if (name === 'GMT') return 0;
  const m = name && /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** The wave of an IANA time zone (null if unknown), from its standard offset in the year of `at`. */
export function waveForZone(timeZone: string, at: Date): number | null {
  const year = at.getUTCFullYear();
  const jan = zoneOffsetMinutes(timeZone, new Date(Date.UTC(year, 0, 1)));
  const jul = zoneOffsetMinutes(timeZone, new Date(Date.UTC(year, 6, 1)));
  if (jan === null || jul === null) return null;
  const standardHours = Math.min(jan, jul) / 60;
  const wave = 2 * Math.ceil((11 - standardHours) / 2) || 0; // || 0: no -0
  return Math.min(24, Math.max(-2, wave));
}

/**
 * How far `wave`'s slots are rotated, in days of a month of `days` days. Wave 12 isn't rotated (its slot is
 * the day of the month). Neighbouring waves are 5/14 of a month apart, so a group doesn't reach the next
 * time zone over a day or two later.
 */
function shift(wave: number, days: number): number {
  const index = (wave + 2) / 2;
  const step = (((index - 7) * 5) % 14 + 14) % 14;
  return Math.round((step * days) / 14);
}

/** The slot (1-based) `wave` plays on game date `date`. */
export function slotFor(date: string, wave: number): number {
  const days = daysInMonth(date.slice(0, 7));
  const day = Number(date.slice(8, 10));
  return ((day - 1 + shift(wave, days)) % days) + 1;
}

/** The date in `month` on which `wave` plays `slot`. */
export function playDate(month: string, slot: number, wave: number): string {
  const days = daysInMonth(month);
  const day = (((slot - 1 - shift(wave, days)) % days) + days) % days;
  return addDays(`${month}-01`, day);
}
