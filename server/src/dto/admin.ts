import type { Difficulty, Locale } from '@shared/types';

/** What players see for a word in each language other than English. Missing = the English label. */
export type WordTranslations = Partial<Record<Exclude<Locale, 'en'>, string>>;

/**
 * Response shapes of the /admin/* API. The admin panel (server/admin) imports these as types, so
 * the server and the panel can't drift apart. Types only: no runtime imports here.
 */

export type ScheduledWord = { wordId: string; label: string };
/**
 * One of the month's word groups. Each release wave plays it on a different day of the month (players get
 * their words around local noon, and the waves go through the groups in different orders).
 */
/** A release wave as the panel describes it: where its players are and when its game day starts. */
export type WaveInfo = {
  wave: number;
  /** The standard UTC offsets of its players, e.g. "UTC+1/+2". */
  utc: string;
  /** A few well-known places in it. */
  places: string;
  /** When its game day starts, e.g. "10:00 UTC". */
  startsUtc: string;
};
export type ScheduleSlot = {
  slot: number;
  words: Record<Difficulty, ScheduledWord | null>;
  /** The first and last day some wave plays it. */
  firstPlay: string;
  lastPlay: string;
  /** When each wave plays it, east to west; `now` marks the waves playing it today. */
  plays: (WaveInfo & { date: string; now: boolean })[];
  /** How many waves are playing it today. */
  playingNow: number;
  /** Some wave has reached it: it can't be changed any more. */
  locked: boolean;
};
export type MonthSchedule = { month: string; slots: ScheduleSlot[] };

export type AdminWord = {
  id: string;
  label: string;
  difficulty: Difficulty;
  enabled: boolean;
  minConfidence: number | null;
  translations: WordTranslations;
  lastUsed: string | null;
  nextUse: string | null;
};

type ReportReason =
  | 'inappropriate'
  | 'spam'
  | 'cheating'
  | 'other'
  | 'wrong_result'
  | 'offensive_name'
  | 'offensive_picture'
  /** Filed by the server about a find that passed but looks suspicious (no reporter). */
  | 'auto_flag';
type ReportStatus = 'open' | 'dismissed' | 'actioned';

/** One report inside a group. `note` is what the reporter wrote: show it as plain text only. */
export type AdminReportItem = {
  id: string;
  reason: ReportReason;
  note: string | null;
  createdAt: string;
  /** The reporter's username (null: deleted account or no username yet). */
  reporter: string | null;
  /** The admin's decision, for a reviewed `wrong_result`. */
  review: 'accept' | 'reject' | 'keep' | null;
};

/**
 * GET /admin/reports: reports grouped by what they're about. A group is one photo (with every report on
 * it), or one player for reports about the player themselves (username, profile picture).
 */
export type AdminReportGroup = {
  /** 's:<submissionId>', 'u:<userId>', or 'deleted' for reports whose photo and player are both gone. */
  key: string;
  status: ReportStatus;
  submission: {
    id: string;
    userId: string;
    status: string;
    confidence: number | null;
    /** What the photo looks like by Claude's judgement: live, screen, print, internet_or_stock, edited, unsure. */
    source: string | null;
    /** Whether the upload proved it came from the real app: verified, verified_weak, missing, failed (null: older or not checked). */
    attestation: string | null;
    /** The word the photo was for (English label). */
    word: string | null;
    imageUrl: string | null;
    /** Set when enough players reported it: hidden from everyone but its owner. */
    hiddenAt: string | null;
    receivedAt: string;
  } | null;
  /** The reported user: named directly, or the owner of the reported photo. `avatarUrl`: their uploaded picture. */
  target: { id: string; username: string | null; bannedAt: string | null; avatarUrl: string | null } | null;
  reports: AdminReportItem[];
  reporterCount: number;
  firstAt: string;
  lastAt: string;
  /** The target's record: every report ever made about them or their photos, and photos removed by moderation. */
  history: { reports: number; removedPhotos: number };
};

/** GET /admin/reports/counts: report groups of each kind (the Moderation tabs). A group can be in two kinds. */
export type AdminReportCounts = { all: number; disputed: number; photo: number; player: number; auto: number };

/** GET /admin/bugs: one bug report. Text fields come from the app: show them as plain text only. */
export type AdminBugReport = {
  id: string;
  status: 'open' | 'closed';
  description: string;
  /** Signed, short-lived URL of the screenshot (null: none, or the reporter deleted their account). */
  screenshotUrl: string | null;
  /** The reporter's username (null: deleted account or no username yet). */
  reporter: string | null;
  device: {
    appVersion: string | null;
    build: string | null;
    platform: string | null;
    osVersion: string | null;
    deviceModel: string | null;
    locale: string | null;
  };
  createdAt: string;
  closedAt: string | null;
};

/** POST /admin/words/translate: how many words got translations, and which failed. */
export type TranslateResult = { translated: number; failed: string[] };

/**
 * One daily word: a word one release wave (WaveInfo: `wave` is the UTC hour its day starts at) played on one date,
 * as one of the four of the month's group `slot`.
 */
export type WordDayStats = WaveInfo & {
  date: string;
  slot: number;
  difficulty: Difficulty;
  wordId: string;
  label: string;
  attempts: number;
  valid: number;
  invalid: number;
  /** valid / (valid + invalid); null with no decided attempts */
  passRate: number | null;
  finders: number;
  /** Average confidence of rejected photos that had one: close to the threshold = maybe too strict */
  avgInvalidConfidence: number | null;
};

/** GET /admin/players: one player in the list. Names come from players: show them as plain text only. */
export type AdminPlayerRow = {
  id: string;
  username: string | null;
  /** The name from Apple or Google. Admins only: players never see each other's. */
  displayName: string | null;
  provider: 'apple' | 'google' | 'dev';
  avatarUrl: string | null;
  isPremium: boolean;
  bannedAt: string | null;
  createdAt: string;
  /** Valid finds, all time. */
  finds: number;
  lastFindAt: string | null;
  /** Open reports about the player or their photos. */
  openReports: number;
};

/** One of a player's photos on their admin page. */
export type AdminPlayerSubmission = {
  id: string;
  /** The word's English label. */
  word: string;
  /** The game day it was for. */
  date: string;
  status: 'pending' | 'valid' | 'invalid' | 'error' | 'removed';
  points: number;
  imageUrl: string | null;
  hiddenAt: string | null;
  receivedAt: string;
};

/** GET /admin/players/:id */
export type AdminPlayerDetail = AdminPlayerRow & {
  usernameChangedAt: string | null;
  /** All-time points: finds plus combo bonuses. */
  points: number;
  monthPoints: number;
  streak: number;
  /** Last sign-in or token refresh: roughly when they last opened the app. */
  lastSeenAt: string | null;
  friends: number;
  /** Reports about the player or their photos, by status. */
  reportsAgainst: { open: number; actioned: number; dismissed: number };
  /** Reports the player made about others. */
  reportsFiled: number;
  /** Newest first, at most 30. */
  recentSubmissions: AdminPlayerSubmission[];
};

/** GET /admin/summary: the panel's dashboard. Exact counts (the list endpoints stop at 50). */
export type AdminSummary = {
  /** Open report groups, counted like the Moderation queue (one per photo, or per player). */
  openReports: number;
  /** When the oldest open report was made: Apple expects action within 24 hours. */
  oldestOpenReportAt: string | null;
  openBugs: number;
  /**
   * What each wave is playing right now, east to west: its game date, the month's group (slot) of that date and
   * its words; null for a difficulty not planned yet.
   */
  today: { waves: (WaveInfo & { date: string; slot: number; words: Record<Difficulty, string | null> })[] };
  /** Unfilled places in the groups some wave plays from today through the next 13 days (4 per group). */
  emptySlots: number;
  /** Photos for words of the last 7 game days, today included. */
  last7: { attempts: number; finds: number; passRate: number | null; finders: number };
  players: { total: number; newLast7: number; banned: number; premium: number };
};
