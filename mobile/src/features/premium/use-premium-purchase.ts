import { useQueryClient } from '@tanstack/react-query';

import type { User } from '@/api/types';
import { useAuth } from '@/auth/auth-provider';
import { dialog } from '@/components/dialog';
import { useAsyncAction } from '@/hooks/use-async-action';
import { t } from '@/i18n';
import { queryKeys } from '@/lib/query-client';
import { buyPremium, type PremiumOffer, restorePremium } from '@/purchases/purchases';

/**
 * Buy or restore Premium. The server decides `isPremium`; the user it returns replaces ours and
 * today's words reload (the Premium word appears). `onPremium` runs once Premium is active.
 */
export function usePremiumPurchase({ onPremium }: { onPremium: () => void }) {
  const { updateUser } = useAuth();
  const queryClient = useQueryClient();
  const { busy, run } = useAsyncAction<'buy' | 'restore'>();

  const apply = async (updated: User) => {
    updateUser(updated);
    await queryClient.invalidateQueries({ queryKey: queryKeys.daily });
    if (updated.isPremium) onPremium();
    else dialog.alert(t('premium.nothingToRestoreTitle'), t('premium.nothingToRestoreBody'));
  };

  const buy = (offer: PremiumOffer) =>
    run(
      'buy',
      async () => {
        const result = await buyPremium(offer);
        if (result !== 'cancelled') await apply(result);
      },
      { errorTitle: t('premium.purchaseFailed') },
    );

  const restore = () =>
    run('restore', async () => apply(await restorePremium()), { errorTitle: t('premium.restoreFailed') });

  return { busy, buy, restore };
}
