import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';

export const dynamic = 'force-dynamic';

export default async function AdminLogin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const d = t(await getLang());
  const sp = await searchParams;
  return (
    <main className="wrap" style={{ maxWidth: 440 }}>
      <h1>{d.adminLogin}</h1>
      {sp.error && <p className="notice bad">{d.loginError}</p>}
      <form className="card" method="post" action="/api/admin/login">
        <label className="field">
          {d.email}
          <input type="email" name="email" required autoComplete="username" />
        </label>
        <label className="field">
          {d.password}
          <input type="password" name="password" required autoComplete="current-password" />
        </label>
        <button className="btn" type="submit">
          {d.signIn}
        </button>
      </form>
    </main>
  );
}
