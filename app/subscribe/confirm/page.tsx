import type { Metadata } from 'next';
import { subscriptionOpen } from '@/lib/confirmations';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import ConfirmForm from '../../confirm-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

// Arrivée depuis le lien du courriel d'inscription : rien n'est confirmé avant le clic sur le bouton.
export default async function ConfirmSubscription({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const d = t(await getLang());
  const { token } = await searchParams;
  const open = await subscriptionOpen(token);
  return (
    <main className="wrap" style={{ maxWidth: 560 }}>
      <h1>{d.confirmSubscribeTitle}</h1>
      {open && typeof token === 'string' ? (
        <div className="card">
          <p>{d.confirmSubscribeText}</p>
          <ConfirmForm action="/api/subscribe/confirm" token={token} label={d.confirmSubscribeButton} />
        </div>
      ) : (
        <p className="notice bad">{d.subscribedBad}</p>
      )}
      <p>
        <a href="/">{d.back}</a>
      </p>
    </main>
  );
}
