import { inviteUsername, rememberInvite } from '@/features/social/pending-invite';

/**
 * Every link that opens the app passes through here first (Expo Router native intent). Invite links are
 * remembered so they still open after sign-in; see features/social/pending-invite.ts. This runs outside the
 * app, so it can't know whether anyone is signed in: the route guards decide what's shown.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const username = inviteUsername(path);
    if (!username) return path;
    rememberInvite(username);
    return `/add/${username}`;
  } catch {
    return path;
  }
}
