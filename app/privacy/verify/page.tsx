import type { Metadata } from 'next';
import { openRightsRequest, RIGHTS_KIND_LABEL } from '@/lib/confirmations';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import ConfirmForm from '../../confirm-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

// Arrivée depuis le lien du courriel Loi 25 : la demande n'est enregistrée (et le retrait ou la
// suppression appliqué) qu'au clic sur le bouton. Le type est affiché avant de confirmer.
export default async function VerifyRights({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const d = t(await getLang());
  const { token } = await searchParams;
  const kind = await openRightsRequest(token);
  return (
    <main className="wrap" style={{ maxWidth: 560 }}>
      <h1>{d.verifyTitle}</h1>
      {kind && typeof token === 'string' ? (
        <div className="card">
          <p>
            <strong>
              {d.rightsKind} : {d[RIGHTS_KIND_LABEL[kind]]}
            </strong>
          </p>
          <p>{d.verifyText}</p>
          {(kind === 'deletion' || kind === 'withdrawal') && <p className="notice warn">{d.verifyImmediate}</p>}
          <ConfirmForm action="/api/privacy/verify" token={token} label={d.verifyButton} />
        </div>
      ) : (
        <p className="notice bad">{d.verifiedBad}</p>
      )}
      <p>
        <a href="/privacy">{d.rightsTitle}</a>
      </p>
    </main>
  );
}
