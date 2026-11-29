import { logger } from '../lib/logger';

/** Sends through Expo's push service, which hands each message to FCM (Android) or APNs (iOS). */

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  /** `url` is the app route a tap opens. */
  data?: { url?: string };
  /** Android channel; it must exist on the device or the notification isn't shown. */
  channelId?: string;
  sound?: 'default';
  priority?: 'default' | 'normal' | 'high';
};

type PushError = { status: 'error'; message: string; details?: { error?: string } };
export type PushTicket = { status: 'ok'; id: string } | PushError;
export type PushReceipt = { status: 'ok' } | PushError;

export type PushSender = {
  /** One ticket per message, in order. */
  send(messages: PushMessage[]): Promise<PushTicket[]>;
  receipts(ids: string[]): Promise<Record<string, PushReceipt>>;
};

const API = 'https://exp.host/--/api/v2/push';
const SEND_BATCH = 100;
const RECEIPT_BATCH = 1000;

const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** `accessToken` is only needed when "enhanced push security" is on for the Expo project. */
export function expoPushSender(accessToken?: string, fetchImpl: typeof fetch = fetch): PushSender {
  const post = async (path: string, body: unknown) => {
    const res = await fetchImpl(`${API}/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { data?: unknown; errors?: unknown };
    if (!res.ok || json.errors) {
      throw new Error(`Expo push ${path} failed (${res.status}): ${JSON.stringify(json.errors ?? json)}`);
    }
    return json.data;
  };

  return {
    async send(messages) {
      const tickets: PushTicket[] = [];
      // One batch after another: well under Expo's 600 notifications per second at this scale.
      for (const batch of chunks(messages, SEND_BATCH)) {
        try {
          tickets.push(...((await post('send', batch)) as PushTicket[]));
        } catch (err) {
          logger.error({ err, count: batch.length }, 'push send failed');
          tickets.push(...batch.map((): PushTicket => ({ status: 'error', message: 'send failed' })));
        }
      }
      return tickets;
    },
    async receipts(ids) {
      const all: Record<string, PushReceipt> = {};
      for (const batch of chunks(ids, RECEIPT_BATCH)) {
        Object.assign(all, (await post('getReceipts', { ids: batch })) as Record<string, PushReceipt>);
      }
      return all;
    },
  };
}
