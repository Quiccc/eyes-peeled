import type { Difficulty, Locale } from '@shared/types';

/** What players see for a word in each language other than English. Missing = the English label. */
export type WordTranslations = Partial<Record<Exclude<Locale, 'en'>, string>>;

/**
 * Response shapes of the /admin/* API. The admin panel (server/admin) imports these as types, so
 * the server and the panel can't drift apart. Types only: no runtime imports here.
 */

export type ScheduledWord = { dailyWordId: string; wordId: string; label: string };
export type ScheduleDay = { date: string; words: Record<Difficulty, ScheduledWord | null> };
export type MonthSchedule = { month: string; today: string; days: ScheduleDay[] };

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
  | 'offensive_picture';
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

export type WordDayStats = {
  date: string;
  difficulty: Difficulty;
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
