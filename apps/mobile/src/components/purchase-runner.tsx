import { useEffect } from 'react';

import { getSettings } from '@/db/settings';
import { useDbQuery } from '@/db/use-db-query';
import { settleApplePurchases, watchApplePurchases } from '@/lib/billing';

/** Apple purchases our server hasn't confirmed yet, at launch and after signing in, and new ones as they come. */
export function PurchaseRunner() {
  const account = useDbQuery(getSettings, [])?.account?.id;
  useEffect(() => {
    if (!account) return;
    settleApplePurchases().catch(() => undefined);
    return watchApplePurchases();
  }, [account]);
  return null;
}
