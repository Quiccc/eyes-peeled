/**
 * Shared API types. These mirror the REST contract in docs/api-contract.md —
 * keep both in sync when the backend changes.
 */

/**
 * Languages the app and API speak. The app sends one as `Accept-Language`; words, photo verdicts
 * and error messages come back in it. Each side lists them in its own array checked against this type
 * (mobile/src/i18n/languages.ts, server/src/i18n/locale.ts).
 */
export type Locale = 'en' | 'es' | 'pt-BR' | 'fr' | 'de' | 'ja' | 'ko' | 'zh-Hans' | 'ru' | 'it' | 'tr' | 'id' | 'hi';

/** 'expert' is the premium-only 4th daily word. */
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';

export type User = {
  id: string;
  /** null until the user picks one on first login */
  username: string | null;
  /** The provider's name. Only set for the signed-in user themself; null for everyone else. */
  displayName: string | null;
  /** The profile picture the player uploaded (a signed link), or null to show their initial. */
  avatarUrl: string | null;
  /**
   * The player's RevenueCat customer id. Only sent for the signed-in user themself (absent for everyone
   * else): RevenueCat's public key can read any customer it can name, and player ids are public.
   */
  billingId?: string;
  /** Bought the one-time Premium purchase (no ads + the daily Premium word). Set by the server only. */
  isPremium: boolean;
  /** When the account was created (ISO 8601). Shown as "Hunting since November". */
  joinedAt: string;
};

export type AuthProvider = 'apple' | 'google';

export type AuthRequest = {
  provider: AuthProvider;
  /** Apple identityToken or Google idToken */
  idToken: string;
  /** Apple only sends the name on first sign-in; forward it so the backend can store it */
  fullName?: string | null;
  /**
   * Apple only: the random nonce whose SHA-256 the app passed to Apple. The server checks the token
   * carries that hash and accepts each nonce once, so a copied sign-in can't be replayed.
   */
  nonce?: string | null;
};

/** Optional body of DELETE /me. */
export type DeleteAccountRequest = {
  /**
   * Apple accounts: a fresh `authorizationCode` from Sign in with Apple (valid ~5 minutes, one use).
   * The server trades it for a token and revokes it, as Apple requires on account deletion.
   */
  appleAuthorizationCode?: string;
};

export type AuthTokens = {
  accessToken: string;
  refreshToken: string;
};

export type AuthResponse = AuthTokens & {
  user: User;
  isNewUser: boolean;
};

export type SubmissionStatus = 'pending' | 'valid' | 'invalid';

export type Submission = {
  id: string;
  wordId: string;
  status: SubmissionStatus;
  /** 0 unless valid */
  points: number;
  /**
   * Combo bonus this find added by linking to an adjacent trail node that is also found
   * (1st link of the day +50, 2nd +100, 3rd +200). 0 unless valid. Not part of `points`.
   */
  comboPoints: number;
  /** Order in which this valid photo arrived for the word (1 = first finder). null unless valid. */
  rank: number | null;
  /** Always null: the verifier's confidence is kept for the admin stats only. */
  confidence: number | null;
  /** Human-readable explanation, mainly for invalid results, in the request's language */
  message: string | null;
  imageUrl: string | null;
  /** Server timestamp, ISO 8601 */
  createdAt: string;
};

export type DailyWord = {
  id: string;
  difficulty: Difficulty;
  word: string;
  /** Points awarded to the very first valid photo */
  maxPoints: number;
  /** How many players have found it so far today */
  foundCount: number;
  /** When the first valid photo of it was received today (ISO 8601); null while nobody has found it. */
  firstFoundAt: string | null;
  /** 'pending' = the user has a photo still being checked (e.g. they closed the app mid-analysis). */
  status: 'open' | 'pending' | 'found';
  /** The user's valid submission when 'found', or the in-flight one when 'pending'. null when 'open'. */
  submission: Submission | null;
};

export type Daily = {
  /**
   * The player's game date, YYYY-MM-DD. Game days start around local noon, from the time zone the app sends
   * (X-Time-Zone); players in different time zones get different words.
   */
  date: string;
  /** ISO 8601 instant of the player's next reset. */
  nextResetAt: string;
  /** Empty while the player waits for their new time zone's day after moving west: words come at nextResetAt. */
  words: DailyWord[];
};

export type LeaderboardScope = 'global' | 'friends';

export type LeaderboardEntry = {
  rank: number;
  user: User;
  points: number;
};

export type Leaderboard = {
  /** YYYY-MM */
  month: string;
  /** ISO 8601 instant of the monthly wipe */
  resetsAt: string;
  entries: LeaderboardEntry[];
  /** The signed-in user's own entry (null if no points this month) */
  me: LeaderboardEntry | null;
  nextCursor: string | null;
};

/** The emoji a friend can react to a find with. The app maps each key to its emoji. */
export type ReactionKind = 'fire' | 'eyes' | 'laugh' | 'wow' | 'clap';

/** Reactions on one find: how many of each kind, and the caller's own (null if none). */
export type Reactions = {
  counts: Partial<Record<ReactionKind, number>>;
  mine: ReactionKind | null;
};

export type FeedItem = {
  submissionId: string;
  user: User;
  word: string;
  difficulty: Difficulty;
  points: number;
  rank: number | null;
  imageUrl: string;
  createdAt: string;
  reactions: Reactions;
};

export type FriendStatus = 'none' | 'friends' | 'outgoing' | 'incoming' | 'blocked';

export type FriendRequest = {
  id: string;
  from: User;
  createdAt: string;
};

/** GET /friends: an accepted friend. */
export type Friend = {
  user: User;
  /** ISO 8601 instant the friendship started */
  since: string;
};

/** GET /friends: a request the current user sent that is still pending. */
export type SentRequest = {
  id: string;
  to: User;
  createdAt: string;
};

export type FriendsList = {
  /** Sorted by username, case-insensitive */
  friends: Friend[];
  /** Newest first */
  sent: SentRequest[];
};

/** GET /blocks: a player the current user blocked. */
export type BlockedUser = {
  user: User;
  blockedAt: string;
};

export type UserSearchResult = {
  user: User;
  friendStatus: FriendStatus;
};

export type UserProfile = {
  user: User;
  friendStatus: FriendStatus;
  /** id of the pending request, when friendStatus is 'incoming' or 'outgoing' */
  requestId: string | null;
  monthPoints: number;
  monthRank: number | null;
  streak: number;
  totalFinds: number;
  /** Today's valid uploads — only visible when friends (or self) */
  today: FeedItem[];
};

/**
 * `wrong_result`: the player says the photo checker got their own photo wrong.
 * `offensive_name` / `offensive_picture`: about a player's username or profile picture.
 */
export type ReportReason =
  | 'inappropriate'
  | 'spam'
  | 'cheating'
  | 'other'
  | 'wrong_result'
  | 'offensive_name'
  | 'offensive_picture';

/** GET /attest/challenge: one-time, valid 5 minutes. */
export type AttestChallenge = { challenge: string };

/** POST /attest/ios: an App Attest key (base64 id) and Apple's attestation of it for the challenge. */
export type AttestKeyRequest = { keyId: string; attestation: string; challenge: string };

/** POST /reports. `note`: optional, at most 500 characters. */
export type ReportRequest = { submissionId?: string; userId?: string; reason: ReportReason; note?: string };

/**
 * GET /reports/mine: what the player has open reports about, so the app shows "Reported" instead of
 * offering the same report again. `submissionIds`: photos (any reason, `wrong_result` too); `userIds`:
 * players reported as players (no photo). Once an admin closes a report it leaves the list.
 */
export type MyReports = { submissionIds: string[]; userIds: string[] };

/**
 * POST /bug-reports (multipart): this JSON in the `report` field, plus an optional JPEG in `screenshot`.
 * `description`: 10 to 2000 characters. The device fields are free text, at most 100 characters each.
 */
export type BugReportRequest = {
  description: string;
  appVersion?: string;
  build?: string;
  platform?: string;
  osVersion?: string;
  deviceModel?: string;
  locale?: string;
};

export type ApiErrorBody = {
  code: string;
  message: string;
};

/** PUT /me/push-token: the Expo push token of this device, and its IANA time zone (e.g. `Europe/Istanbul`). */
export type PushTokenRequest = { token: string; platform: 'ios' | 'android'; timeZone?: string };

/** Which push notifications the player gets (all on by default). */
export type NotificationPrefs = {
  /** "New words are live" when the day resets */
  daily: boolean;
  /** Friend requests, and when someone accepts yours */
  friendRequests: boolean;
  /** A friend moved ahead of you on the friends board, and your friends-board result when a month ends */
  leaderboard: boolean;
  /** A friend reacted to your find */
  reactions: boolean;
  /** Your streak ends soon and you haven't found anything today */
  streak: boolean;
  /** A friend found all of today's words */
  friendActivity: boolean;
};
