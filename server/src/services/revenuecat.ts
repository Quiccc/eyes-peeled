import { eq, or } from 'drizzle-orm';

import type { Ctx } from '../context';
import { users, type UserRow } from '../db/schema';
import { HttpError } from '../lib/errors';
import { logger } from '../lib/logger';
import { isUuid } from '../lib/validation';

const API = 'https://api.revenuecat.com/v1';
const ENTITLEMENT = 'premium';

type Subscriber = {
  subscriber?: { entitlements?: Record<string, { expires_date: string | null } | undefined> };
};

/** Ask RevenueCat whether this customer owns Premium. */
async function customerHasPremium(ctx: Ctx, customerId: string): Promise<boolean> {
  const res = await fetch(`${API}/subscribers/${encodeURIComponent(customerId)}`, {
    headers: { Authorization: `Bearer ${ctx.env.REVENUECAT_SECRET_KEY}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new HttpError(502, 'server_error', "We couldn't reach the store. Please try again.");
  const body = (await res.json()) as Subscriber;
  const ent = body.subscriber?.entitlements?.[ENTITLEMENT];
  if (!ent) return false;
  // Lifetime purchases have expires_date null.
  return ent.expires_date === null || new Date(ent.expires_date) > ctx.clock.now();
}

/**
 * Whether the user owns Premium. The app uses the private billing id as the RevenueCat customer
 * (security-report.md F35); players who bought before that have their purchase under their user id.
 * That old customer is only asked about for someone who has Premium already: the v1 API creates any
 * customer it is asked about, and new customers must not be made under public ids.
 */
async function hasPremium(ctx: Ctx, user: UserRow): Promise<boolean> {
  if (await customerHasPremium(ctx, user.billingId)) return true;
  return user.isPremium && (await customerHasPremium(ctx, user.id));
}

/** The player a RevenueCat customer id belongs to: their billing id, or their user id from before billing ids. */
async function userForCustomer(ctx: Ctx, customerId: string | undefined): Promise<UserRow | null> {
  if (!isUuid(customerId)) return null; // anonymous RevenueCat ids are not ours
  const [row] = await ctx.db
    .select()
    .from(users)
    .where(or(eq(users.billingId, customerId), eq(users.id, customerId)));
  return row ?? null;
}

async function setPremium(ctx: Ctx, userId: string, isPremium: boolean): Promise<UserRow | null> {
  const [row] = await ctx.db.update(users).set({ isPremium }).where(eq(users.id, userId)).returning();
  return row ?? null;
}

/** POST /me/purchases/sync. In dev without a secret key, grants Premium (like the app's mock). */
export async function syncPremium(ctx: Ctx, user: UserRow): Promise<UserRow> {
  const owns = ctx.env.REVENUECAT_SECRET_KEY ? await hasPremium(ctx, user) : ctx.env.NODE_ENV !== 'production';
  return (await setPremium(ctx, user.id, owns)) ?? user;
}

/** Account deletion: remove the RevenueCat customer, and the one under the user id from before billing ids. Best effort. */
export async function deleteCustomer(ctx: Ctx, user: UserRow): Promise<void> {
  if (!ctx.env.REVENUECAT_SECRET_KEY) return;
  for (const customerId of [user.billingId, user.id]) {
    try {
      const res = await fetch(`${API}/subscribers/${encodeURIComponent(customerId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${ctx.env.REVENUECAT_SECRET_KEY}` },
        signal: AbortSignal.timeout(10_000),
      });
      // 404: this player never had a customer there.
      if (!res.ok && res.status !== 404) throw new Error(`RevenueCat answered ${res.status}`);
    } catch (e) {
      logger.warn({ err: e, userId: user.id }, 'RevenueCat delete failed');
    }
  }
}

const GRANT = new Set(['INITIAL_PURCHASE', 'NON_RENEWING_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE']);

/** RevenueCat's cancel_reason for a refund. Other reasons (e.g. UNSUBSCRIBE) leave access in place. */
const REFUND = 'CUSTOMER_SUPPORT';

export type WebhookEvent = {
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  entitlement_ids?: string[] | null;
  transferred_from?: string[];
  transferred_to?: string[];
  cancel_reason?: string;
};

/**
 * Set isPremium from what RevenueCat says the user owns now. Without a secret key (dev) there is
 * nothing to ask, so `assumed` (what the event implies) is used. A RevenueCat outage throws, so the
 * webhook answers 5xx and RevenueCat retries it.
 */
async function applyEntitlement(ctx: Ctx, user: UserRow | null, assumed: boolean): Promise<void> {
  if (!user) return;
  const owns = ctx.env.REVENUECAT_SECRET_KEY ? await hasPremium(ctx, user) : assumed;
  await setPremium(ctx, user.id, owns);
}

/** RevenueCat webhook. Keeps isPremium right without the app (refunds, transfers). */
export async function handleWebhook(ctx: Ctx, event: WebhookEvent): Promise<void> {
  const type = event.type ?? '';

  if (type === 'TRANSFER') {
    // The event alone doesn't say the transferred purchase includes Premium, so ask.
    for (const id of event.transferred_from ?? []) await applyEntitlement(ctx, await userForCustomer(ctx, id), false);
    for (const id of event.transferred_to ?? []) await applyEntitlement(ctx, await userForCustomer(ctx, id), true);
    return;
  }
  const user =
    (await userForCustomer(ctx, event.app_user_id)) ?? (await userForCustomer(ctx, event.original_app_user_id));
  if (!user) return;
  if (event.entitlement_ids && !event.entitlement_ids.includes(ENTITLEMENT)) return;

  // Grants are confirmed with RevenueCat too (when the secret key is set, as in production), so the
  // webhook secret alone can't hand out Premium.
  if (GRANT.has(type)) await applyEntitlement(ctx, user, true);
  // A lifetime purchase is only lost through a refund. Even then the user may own Premium through
  // another purchase, so ask RevenueCat rather than revoking outright.
  else if (type === 'CANCELLATION' && event.cancel_reason === REFUND) await applyEntitlement(ctx, user, false);
  else if (type === 'EXPIRATION') await applyEntitlement(ctx, user, false);
}
