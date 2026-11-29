/**
 * An invite link opened before the player could see it (signed out, or still picking a username). The
 * Stack.Protected guards send them to sign-in instead, so the link is remembered here and opened once they're in.
 * Kept in memory: it's for this launch only.
 */
let pending: string | null = null;

/** The username in an invite link or path: https://eyespeeled.app/add/<name>, eyespeeled://add/<name> or /add/<name>. */
export function inviteUsername(pathOrUrl: string): string | null {
  const match = /(?:^|[/:])add\/([A-Za-z0-9_]+)\/?(?:[?#].*)?$/.exec(pathOrUrl);
  return match ? match[1]!.toLowerCase() : null;
}

export function rememberInvite(username: string) {
  pending = username;
}

/** The remembered invite, once: later calls get null. */
export function takePendingInvite(): string | null {
  const username = pending;
  pending = null;
  return username;
}
