import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import RightsForm from './rights-form';

export const dynamic = 'force-dynamic';

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const lang = await getLang();
  const d = t(lang);
  const sp = await searchParams;
  return (
    <main className="wrap" style={{ maxWidth: 720 }}>
      <h1>{d.rightsTitle}</h1>
      {sp.verified === '1' && <p className="notice">{d.verifiedOk}</p>}
      {sp.verified === '0' && <p className="notice bad">{d.verifiedBad}</p>}
      <p>{d.rightsIntro}</p>
      <RightsForm lang={lang} />
      <p>
        <a href="/">{d.back}</a>
      </p>
    </main>
  );
}
