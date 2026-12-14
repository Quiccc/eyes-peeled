import { File } from 'expo-file-system';

import { request } from './client';
import { mockApi } from './mock';
import type {
  AttestChallenge,
  AttestKeyRequest,
  AuthRequest,
  AuthResponse,
  BlockedUser,
  BugReportRequest,
  Daily,
  DeleteAccountRequest,
  FeedItem,
  FriendRequest,
  FriendsList,
  Leaderboard,
  LeaderboardScope,
  MyReports,
  NotificationPrefs,
  PushTokenRequest,
  ReactionKind,
  Reactions,
  ReportRequest,
  Submission,
  User,
  UserProfile,
  UserSearchResult,
} from './types';

export type PhotoFile = { uri: string; name: string; type: string };

/** Every backend call the app makes. Implemented by the HTTP client and by the in-memory mock. */
export type Api = {
  // auth & account
  signIn(req: AuthRequest): Promise<AuthResponse>;
  signOut(): Promise<void>;
  getMe(): Promise<User>;
  updateMe(patch: { username: string }): Promise<User>;
  deleteMe(req?: DeleteAccountRequest): Promise<void>;
  getMyProfile(): Promise<UserProfile>;
  /** Upload a square JPEG as the profile picture. Returns the user with the new `avatarUrl`. */
  setAvatar(photo: PhotoFile): Promise<User>;
  /** Remove the uploaded profile picture (back to the Google picture or initial). */
  removeAvatar(): Promise<User>;

  // push notifications
  registerPushToken(req: PushTokenRequest): Promise<void>;
  unregisterPushToken(token: string): Promise<void>;
  getNotificationPrefs(): Promise<NotificationPrefs>;
  updateNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<NotificationPrefs>;

  // purchases
  /** Ask the server to re-check the user's RevenueCat entitlement (after a purchase/restore). Returns the updated user. */
  syncPurchases(): Promise<User>;

  // game
  getDaily(): Promise<Daily>;
  /** `attestation`: the JSON from features/hunt/attestation.ts, when the device made one. */
  submitPhoto(wordId: string, photo: PhotoFile, attestation?: string | null): Promise<Submission>;
  getSubmission(id: string): Promise<Submission>;
  /** iOS App Attest key registration: a one-time challenge, then Apple's attestation of the new key. */
  attestChallenge(): Promise<AttestChallenge>;
  registerAttestKey(req: AttestKeyRequest): Promise<void>;

  // leaderboard
  getLeaderboard(params: { scope: LeaderboardScope; cursor?: string | null }): Promise<Leaderboard>;

  // social
  getFeedToday(): Promise<FeedItem[]>;
  getFriends(): Promise<FriendsList>;
  getFriendRequests(): Promise<FriendRequest[]>;
  sendFriendRequest(userId: string): Promise<void>;
  respondFriendRequest(requestId: string, action: 'accept' | 'decline'): Promise<void>;
  removeFriend(userId: string): Promise<void>;
  searchUsers(q: string): Promise<UserSearchResult[]>;
  getUserProfile(userId: string): Promise<UserProfile>;
  /** The player an invite link names. 404 if there's no such player you can see. */
  getUserByUsername(username: string): Promise<UserProfile>;
  /** React to a friend's find today, or change the reaction. */
  setReaction(submissionId: string, kind: ReactionKind): Promise<Reactions>;
  clearReaction(submissionId: string): Promise<Reactions>;

  // safety
  report(params: ReportRequest): Promise<void>;
  /** What the player has open reports about, so the app shows them as already reported. */
  getMyReports(): Promise<MyReports>;
  /** Report a bug in the app, with an optional screenshot (a JPEG). */
  reportBug(report: BugReportRequest, screenshot?: PhotoFile): Promise<void>;
  blockUser(userId: string): Promise<void>;
  unblockUser(userId: string): Promise<void>;
  getBlockedUsers(): Promise<BlockedUser[]>;
};

const httpApi: Api = {
  signIn: (req) => request('/auth/signin', { method: 'POST', body: req, anonymous: true }),
  signOut: () => request('/auth/signout', { method: 'POST' }),
  getMe: () => request('/me'),
  updateMe: (patch) => request('/me', { method: 'PATCH', body: patch }),
  deleteMe: (req) => request('/me', { method: 'DELETE', body: req }),
  getMyProfile: () => request('/me/profile'),
  setAvatar: (photo) => {
    const form = new FormData();
    // An expo-file-system File, like submitPhoto below (Expo's fetch rejects { uri, name, type }).
    form.append('photo', new File(photo.uri) as unknown as Blob, photo.name);
    return request('/me/avatar', { method: 'PUT', form });
  },
  removeAvatar: () => request('/me/avatar', { method: 'DELETE' }),

  registerPushToken: (req) => request('/me/push-token', { method: 'PUT', body: req }),
  unregisterPushToken: (token) => request('/me/push-token', { method: 'DELETE', body: { token } }),
  getNotificationPrefs: () => request('/me/notifications'),
  updateNotificationPrefs: (patch) => request('/me/notifications', { method: 'PATCH', body: patch }),

  syncPurchases: () => request('/me/purchases/sync', { method: 'POST' }),

  getDaily: () => request('/daily'),
  submitPhoto: (wordId, photo, attestation) => {
    const form = new FormData();
    if (attestation) form.append('attestation', attestation);
    // Expo's fetch (the global fetch since SDK 58) only sends FormData parts that are strings or
    // Blob-like files with bytes(). React Native's old { uri, name, type } descriptor makes it throw
    // before anything is sent, which surfaced as "You seem to be offline". An expo-file-system File
    // reads the JPEG from disk when the request is built.
    form.append('photo', new File(photo.uri) as unknown as Blob, photo.name);
    return request(`/words/${encodeURIComponent(wordId)}/submissions`, { method: 'POST', form });
  },
  getSubmission: (id) => request(`/submissions/${encodeURIComponent(id)}`),
  attestChallenge: () => request('/attest/challenge'),
  registerAttestKey: (req) => request('/attest/ios', { method: 'POST', body: req }),

  getLeaderboard: ({ scope, cursor }) => request('/leaderboard', { query: { scope, cursor } }),

  getFeedToday: () => request('/feed/today'),
  getFriends: () => request('/friends'),
  getFriendRequests: () => request('/friends/requests'),
  sendFriendRequest: (userId) => request('/friends/requests', { method: 'POST', body: { userId } }),
  respondFriendRequest: (requestId, action) =>
    request(`/friends/requests/${encodeURIComponent(requestId)}/${action}`, { method: 'POST' }),
  removeFriend: (userId) => request(`/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  searchUsers: (q) => request('/users/search', { query: { q } }),
  getUserProfile: (userId) => request(`/users/${encodeURIComponent(userId)}`),
  getUserByUsername: (username) => request(`/users/by-username/${encodeURIComponent(username)}`),
  setReaction: (submissionId, kind) =>
    request(`/submissions/${encodeURIComponent(submissionId)}/reaction`, { method: 'PUT', body: { kind } }),
  clearReaction: (submissionId) =>
    request(`/submissions/${encodeURIComponent(submissionId)}/reaction`, { method: 'DELETE' }),

  report: (params) => request('/reports', { method: 'POST', body: params }),
  getMyReports: () => request('/reports/mine'),
  reportBug: (report, screenshot) => {
    const form = new FormData();
    form.append('report', JSON.stringify(report));
    // An expo-file-system File, like submitPhoto (Expo's fetch rejects { uri, name, type }).
    if (screenshot) form.append('screenshot', new File(screenshot.uri) as unknown as Blob, screenshot.name);
    return request('/bug-reports', { method: 'POST', form });
  },
  blockUser: (userId) => request('/blocks', { method: 'POST', body: { userId } }),
  unblockUser: (userId) => request(`/blocks/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  getBlockedUsers: () => request('/blocks'),
};

const MOCK_REQUESTED = process.env.EXPO_PUBLIC_USE_MOCK_API === 'true';
const HAS_API_URL = !!process.env.EXPO_PUBLIC_API_URL;

// Falling back to the mock when the URL is missing is a dev convenience. In a release build it would
// quietly ship a fake backend, so fail at launch instead (the mock can still be chosen on purpose).
if (!__DEV__ && !HAS_API_URL && !MOCK_REQUESTED) {
  throw new Error(
    'EXPO_PUBLIC_API_URL is not set for this release build. Set it in the EAS build profile, ' +
      'or set EXPO_PUBLIC_USE_MOCK_API=true to ship the mock backend on purpose.',
  );
}

export const USE_MOCK_API = MOCK_REQUESTED || !HAS_API_URL;

export const api: Api = USE_MOCK_API ? mockApi : httpApi;
