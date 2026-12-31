// Every source that can answer in Chat, in one list: DreamStream usage and each key the person has, on this device or
// saved to the account, with what is left on it. The row in use says so and is open; any other one can take over from
// here. An admin also sees DreamStream's own keys and the services it looks things up in, under their own headings.

import React, { useState } from 'react';
import { Database, ExternalLink, Gauge, KeyRound, RefreshCw } from 'lucide-react';
import type { AccountProviderUsageRow } from '../../../shared/accountProviderUsage';
import { PROVIDER_BALANCE_CAPABILITIES, type BalanceProvider } from '../../../shared/providerBalances';
import { getProviderDef, providerShortLabel } from '../../../shared/providers';
import { PROVIDER_META } from '../../../services/apiKeys';
import { useBuyLinks } from '../../../services/appBridge';
import { answerWithDreamStream, answerWithKey } from '../../../services/chatSourceSwitch';
import type { DataSourceBudget } from '../../../services/dataSourceBudgets';
import { platformCredential, refreshCredential, reportsBalance, useSourceReading, type SourceCredential } from '../../../services/sourceBalances';
import { dreamstreamView, keyView, type SourceView } from '../../../services/sourceView';
import { cn } from '../../../lib/utils';
import { openApiKeysLink } from '../../account/accountNav';
import { FOCUS_RING, INK, MUTED, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { useFormFactor } from '../../comicstudio/mobile/useFormFactor';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { BottomSheet, SideSheet } from '../../ds/sheet';
import { Skeleton } from '../../ds/Skeleton';
import { StatusBanner } from '../../ds/StatusBanner';
import { useOnline } from '../../ds/useOnline';
import { ProviderLogo, hasProviderLogo } from '../../providerLogos';
import { API_KEYS_HREF } from '../links';
import { useGovernedViewer } from '../useUsageAllowance';
import { useAnsweringSource, type AnsweringSource } from './chatSources';
import { SourceRow } from './SourceRow';
import { useSourceFacts } from './useSourceFacts';

const LINK = cn('inline-flex min-h-8 items-center gap-1 text-[length:var(--ds-text-sm)] font-medium underline underline-offset-2 coarse:min-h-11', INK, RADIUS_CONTROL, FOCUS_RING);

const PageLink: React.FC<{ href: string; name: string; children: React.ReactNode }> = ({ href, name, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className={LINK}>
    {children}
    <ExternalLink aria-hidden className="size-3.5" />
    <span className="sr-only">(opens {name} in a new tab)</span>
  </a>
);

const SettingsLink: React.FC<{ onLeave: () => void; children: React.ReactNode }> = ({ onLeave, children }) => (
  <a
    href={API_KEYS_HREF} className={LINK}
    onClick={(event) => {
      openApiKeysLink(event);
      if (event.defaultPrevented) onLeave();
    }}
  >
    {children}
  </a>
);

/** One button that hands the chat to this source, with what it means beside it. */
const Switch: React.FC<{ label: string; means: string; onSwitch: () => Promise<boolean> }> = ({ label, means, onSwitch }) => {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return (
    <div className="grid justify-items-start gap-1.5">
      <Button
        size="sm" loading={state === 'busy'}
        onClick={() => {
          setState('busy');
          void onSwitch().catch(() => false).then((done) => {
            setState(done ? 'idle' : 'failed');
            if (done) announce('Switched. This source answers now.');
          });
        }}
      >
        {label}
      </Button>
      <p className={cn('m-0 text-xs leading-5', MUTED)} aria-live="polite">{state === 'failed' ? 'That did not go through. Try again in a moment.' : means}</p>
    </div>
  );
};

const PickModel: React.FC<{ why: string; onPick: () => void }> = ({ why, onPick }) => (
  <div className="grid justify-items-start gap-1.5">
    <p className={cn('m-0 text-xs leading-5', MUTED)}>{why}</p>
    <Button size="sm" variant="outline" onClick={onPick}>Pick a model</Button>
  </div>
);

interface RowShared {
  source: AnsweringSource;
  online: boolean;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  onPickModel: () => void;
  onLeave: () => void;
}

const sourceIcon = (provider: string) => (hasProviderLogo(provider) ? <ProviderLogo provider={provider} /> : <KeyRound />);

const KeyRow: React.FC<RowShared & { credential: SourceCredential; measured?: AccountProviderUsageRow; buyLinks: boolean }> = ({
  credential, measured, buyLinks, source, online, openId, setOpenId, onPickModel, onLeave
}) => {
  const reading = useSourceReading(credential.id);
  const { ownerId, payer, provider, allowance } = source;
  const own = credential.where !== 'platform';
  const current = own && payer?.kind === 'key' && payer.credential.id === credential.id;
  const view = keyView({ credential, reading, measured, signedIn: ownerId !== null, online });
  const def = getProviderDef(credential.provider);
  const name = providerShortLabel(credential.provider);
  const page = (buyLinks && def?.fundsUrl) || def?.keysUrl || PROVIDER_META[credential.provider as keyof typeof PROVIDER_META]?.keysUrl;
  const asks = reportsBalance(credential.provider);
  const open = openId === credential.id;
  const elsewhere = credential.where === 'account' ? 'Saved to your account' : '';

  return (
    <SourceRow
      icon={sourceIcon(credential.provider)} name={name} tail={credential.tail} title={[credential.name, elsewhere].filter(Boolean).join(' · ')}
      view={view} current={current} busy={reading.state === 'checking'} open={open} onToggle={() => setOpenId(open ? null : credential.id)}
    >
      {own && !current && !credential.off && !credential.invalid && !reading.refused ? (
        !def ? (
          <p className={cn('m-0 text-xs leading-5', MUTED)}>Used for pictures and voice, not for answers in Chat.</p>
        ) : credential.provider !== provider ? (
          <PickModel why={`This key answers when the chat uses one of ${name}’s models.`} onPick={onPickModel} />
        ) : ownerId ? (
          <Switch
            label="Answer with this key"
            means={credential.where === 'account' && allowance?.usePlatformAllowance
              ? `Answers are then charged to this key, and so is other work with ${name} on your account.`
              : credential.inUse ? 'Every chat on this device is then charged to this key.' : `Answers are then charged to this key. It becomes your ${name} key everywhere in DreamStream.`}
            onSwitch={() => answerWithKey(ownerId, credential, allowance)}
          />
        ) : null
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {asks && !credential.off ? (
          <Button size="sm" variant="outline" loading={reading.state === 'checking'} disabled={!ownerId || !online} onClick={() => void refreshCredential(ownerId, credential, { force: true })}>
            <RefreshCw aria-hidden className={cn('size-3.5', reading.state === 'checking' && 'hidden')} />
            Check now
          </Button>
        ) : null}
        {page ? <PageLink href={page} name={name}>{asks && buyLinks && def?.fundsUrl ? 'Add funds' : `Open ${name}`}</PageLink> : null}
        {own && (credential.off || credential.invalid || reading.refused) ? <SettingsLink onLeave={onLeave}>{credential.off ? 'Turn it on in Settings' : 'Replace it in Settings'}</SettingsLink> : null}
      </div>
    </SourceRow>
  );
};

const DreamStreamRow: React.FC<RowShared & { view: SourceView }> = ({ view, source, openId, setOpenId, onPickModel }) => {
  const { payer, provider, allowance, credentials, admin } = source;
  const current = payer?.kind === 'dreamstream';
  const served = getProviderDef(provider ?? '')?.platformServed === true;
  const deviceKey = credentials.some((c) => c.provider === provider && c.where === 'device' && c.inUse && !c.off);
  const open = openId === 'dreamstream';
  const shown = admin && !allowance?.governed ? { ...view, note: 'Your account has no usage limit. These answers are paid from the platform keys below.' } : view;
  return (
    <SourceRow icon={<Gauge />} name="DreamStream usage" view={shown} current={current} open={open} onToggle={() => setOpenId(open ? null : 'dreamstream')}>
      {current || allowance?.exhausted || payer?.kind === 'off' ? null : !served ? (
        <PickModel why={`This chat uses ${providerShortLabel(provider ?? '')}, which answers only with your own key. Another model can answer with DreamStream.`} onPick={onPickModel} />
      ) : (
        <Switch
          label="Answer with DreamStream"
          means={allowance?.usePlatformAllowance ? 'Every chat on this device then uses your DreamStream usage. Your key stays saved.' : 'Turns DreamStream usage back on for your account. Your key stays saved.'}
          onSwitch={() => answerWithDreamStream(allowance, deviceKey)}
        />
      )}
    </SourceRow>
  );
};

const dataSourceView = ({ used, budget, period, known }: DataSourceBudget): SourceView => {
  const left = Math.max(0, budget - used);
  return {
    left: left.toLocaleString(), leftWord: 'left', instead: null, short: null, about: !known,
    limit: { text: `of ${budget.toLocaleString()} requests a ${period}`, share: left / budget },
    used: `${used.toLocaleString()} used ${period === 'day' ? 'today' : 'this month'}`,
    read: null, trouble: false, facts: [],
    note: !known ? 'Counted since the last restart, so earlier requests this month may be missing.' : left === 0 ? 'Used up for now. Answers use another source, or say that this one is not available.' : 'Free requests DreamStream may make to this service. Answers look things up here.'
  };
};

const Heading: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => <h3 id={id} className={cn('m-0 px-2 pb-1 pt-5', OVERLINE)}>{children}</h3>;
const Quiet: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className={cn('m-0 px-2 py-2 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>{children}</p>;
const Waiting: React.FC = () => <div className="grid gap-2 px-2 py-3" aria-busy><Skeleton shape="text" className="w-2/3" /><Skeleton shape="text" className="w-1/2" /></div>;

const PLATFORM_ASKED = (Object.keys(PROVIDER_BALANCE_CAPABILITIES) as BalanceProvider[]).filter(reportsBalance);

export const SourcesList: React.FC<{ onPickModel: () => void; onLeave: () => void }> = ({ onPickModel, onLeave }) => {
  const source = useAnsweringSource();
  const { ownerId, admin, payer, credentials, allowance, provider } = source;
  const online = useOnline();
  const facts = useSourceFacts(ownerId, admin, online);
  const buyLinks = useBuyLinks(useGovernedViewer());
  const [openId, setOpenId] = useState<string | null>(() => (payer?.kind === 'key' ? payer.credential.id : payer?.kind === 'dreamstream' ? 'dreamstream' : null));
  const shared: RowShared = { source, online, openId, setOpenId, onPickModel, onLeave };
  const usage = dreamstreamView(allowance);
  const showPlatform = admin && allowance?.governed === false;
  const platform = [...new Set<BalanceProvider>([...(facts.platform ?? []), ...(provider && payer?.kind === 'dreamstream' ? [provider as BalanceProvider] : [])])]
    .filter((p) => PLATFORM_ASKED.includes(p))
    .sort((a, b) => PLATFORM_ASKED.indexOf(a) - PLATFORM_ASKED.indexOf(b));

  return (
    <div className="px-2 pb-6 pt-2 sm:px-3">
      {!online ? (
        <StatusBanner tone="offline" className="mx-2 mb-2">You see the last readings. New ones come when you’re back.</StatusBanner>
      ) : !ownerId ? (
        <StatusBanner className="mx-2 mb-2" title="You’re signed out.">Sign in to see your DreamStream usage and what is left on your keys.</StatusBanner>
      ) : null}
      <ul aria-label="Sources for your chats" className="m-0 list-none p-0">
        {ownerId && usage ? <DreamStreamRow {...shared} view={usage} /> : null}
        {credentials.map((credential) => (
          <KeyRow key={credential.id} {...shared} credential={credential} buyLinks={buyLinks} measured={facts.measured?.find((row) => row.provider === credential.provider)} />
        ))}
      </ul>
      {ownerId && online && !usage ? <Quiet>Your DreamStream usage could not be read just now.</Quiet> : null}
      {credentials.length === 0 ? <Quiet>{allowance?.governed === false ? 'A key you add shows its balance here.' : 'With a key of your own, chats go on when DreamStream usage runs out, and you see its balance here.'}</Quiet> : null}
      <div className="px-2 pt-2"><SettingsLink onLeave={onLeave}>{credentials.length ? 'Add or change keys in Settings' : 'Add a key in Settings'}</SettingsLink></div>
      {showPlatform ? (
        <>
          <section aria-labelledby="sources-platform">
            <Heading id="sources-platform">Platform keys</Heading>
            {platform.length ? (
              <ul className="m-0 list-none p-0">{platform.map((p) => <KeyRow key={p} {...shared} credential={platformCredential(p)} buyLinks={buyLinks} />)}</ul>
            ) : facts.platform === undefined && online ? <Waiting /> : <Quiet>{facts.platform ? 'No platform key has been read yet.' : 'The platform keys could not be read just now.'}</Quiet>}
          </section>
          <section aria-labelledby="sources-data">
            <Heading id="sources-data">Data sources</Heading>
            {facts.dataSources?.length ? (
              <ul className="m-0 list-none p-0">
                {facts.dataSources.map((row) => {
                  const id = `data/${row.id}`;
                  return <SourceRow key={id} icon={<Database />} name={row.name} view={dataSourceView(row)} open={openId === id} onToggle={() => setOpenId(openId === id ? null : id)} />;
                })}
              </ul>
            ) : facts.dataSources === undefined && online ? <Waiting /> : <Quiet>{facts.dataSources ? 'Nothing has been looked up yet today.' : 'The data sources could not be read just now.'}</Quiet>}
          </section>
        </>
      ) : null}
    </div>
  );
};

export const SourcesSheet: React.FC<{ onClose: () => void; onPickModel: () => void }> = ({ onClose, onPickModel }) => {
  const phone = useFormFactor().width < 640;
  const pick = () => {
    onClose();
    onPickModel();
  };
  const list = <SourcesList onPickModel={pick} onLeave={onClose} />;
  return phone ? (
    <BottomSheet open onClose={onClose} label="Usage and balances" title="Usage and balances" detents={['half', 'full']} initialDetent={1}>{list}</BottomSheet>
  ) : (
    <SideSheet open modal onClose={onClose} label="Usage and balances" title="Usage and balances" width={440}>{list}</SideSheet>
  );
};
