// What the list of sources reads when it opens (and nothing on a clock): a fresh balance for every key that can be
// asked and has none under 15 minutes old, this app's own record of the month, and for an admin DreamStream's keys and
// the services it looks things up in. A part that cannot be read says so; the rest still shows.

import { useEffect, useState } from 'react';
import type { AccountProviderUsageRow } from '../../../shared/accountProviderUsage';
import type { BalanceProvider } from '../../../shared/providerBalances';
import { fetchAccountProviderUsage } from '../../../services/accountProviderUsage';
import { getPlatformBalances } from '../../../services/adminProviderBalances';
import { getAccountKeyMeta } from '../../../services/apiKeys';
import { fetchDataSourceBudgets, type DataSourceBudget } from '../../../services/dataSourceBudgets';
import { credentialId, listSourceCredentials, refreshCredential, seedReading } from '../../../services/sourceBalances';

/** undefined while it is being read, null when it could not be. */
type Part<T> = T | null | undefined;

export interface SourceFacts {
  measured: Part<AccountProviderUsageRow[]>;
  platform: Part<BalanceProvider[]>;
  dataSources: Part<DataSourceBudget[]>;
}

const WAITING: SourceFacts = { measured: undefined, platform: undefined, dataSources: undefined };

/** The reading the server kept for the account's saved key: the same key may also be on this device. */
const seedFromAccount = (report: Parameters<typeof seedReading>[1], ownerId: string) => {
  const saved = getAccountKeyMeta().find((m) => m.provider === report.provider)?.suffix?.slice(-4);
  const row = saved ? listSourceCredentials().find((c) => c.provider === report.provider && c.tail === saved) : undefined;
  if (row) seedReading(row.id, report, ownerId);
};

export function useSourceFacts(ownerId: string | null, admin: boolean, online: boolean): SourceFacts {
  const [facts, setFacts] = useState<SourceFacts>(WAITING);
  useEffect(() => {
    if (!ownerId || !online) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const keep = (next: Partial<SourceFacts>) => {
      if (!signal.aborted) setFacts((now) => ({ ...now, ...next }));
    };
    void fetchAccountProviderUsage(ownerId, signal)
      .then((report) => {
        if (signal.aborted) return;
        for (const reading of report.balanceReports) seedFromAccount(reading, ownerId);
        keep({ measured: report.sources.models === 'available' ? report.providers : null });
      }, () => keep({ measured: null }))
      // What the server had kept may already be fresh, so the providers are asked after it.
      .then(() => {
        if (!signal.aborted) for (const credential of listSourceCredentials()) void refreshCredential(ownerId, credential);
      });
    if (admin) {
      void getPlatformBalances(ownerId, signal).then(({ available, balanceReports }) => {
        if (signal.aborted) return;
        for (const report of balanceReports) seedReading(credentialId(report.provider, 'platform'), report, ownerId);
        keep({ platform: available || balanceReports.length ? balanceReports.map((r) => r.provider) : null });
      }, () => keep({ platform: null }));
      void fetchDataSourceBudgets(ownerId, signal).then((rows) => keep({ dataSources: rows }), () => keep({ dataSources: null }));
    }
    return () => controller.abort();
  }, [ownerId, admin, online]);
  return facts;
}
