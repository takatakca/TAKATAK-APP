'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { usePathname } from 'next/navigation';
import { t, type Lang } from '@/lib/i18n';

const KEY = 'takatak.signup.v1';
const DELAY_MS = 25_000;
const SNOOZE_MS = 30 * 86_400_000;

// Inscription non bloquante : jamais aux membres (témoin takatak_member), jamais dans
// le tableau de bord, l'admin ni les pages de confirmation, après 25 s de lecture, et pas de nouveau pendant 30 jours
// après « Plus tard ». Case de consentement décochée par défaut, double confirmation.
export default function SignupPopup({ lang }: { lang: Lang }) {
  const path = usePathname();
  const [show, setShow] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle');
  const d = t(lang);

  useEffect(() => {
    if (['/dashboard', '/admin', '/subscribe', '/privacy/verify'].some((p) => path.startsWith(p))) return;
    if (document.cookie.split('; ').some((c) => c.startsWith('takatak_member='))) return;
    try {
      const v = localStorage.getItem(KEY);
      if (v === 'done') return;
      if (v?.startsWith('later:') && Date.now() - Number(v.slice(6)) < SNOOZE_MS) return;
    } catch {
      return;
    }
    const timer = setTimeout(() => setShow(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, [path]);

  function later() {
    setShow(false);
    try {
      localStorage.setItem(KEY, `later:${Date.now()}`);
    } catch {}
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState('busy');
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: f.get('email'),
          name: f.get('name'),
          business: f.get('business'),
          website: f.get('website'),
          consent: f.get('consent') === 'on',
          lang,
        }),
      });
      setState(res.ok ? 'sent' : 'error');
      if (res.ok) localStorage.setItem(KEY, 'done');
    } catch {
      setState('error');
    }
  }

  if (!show) return null;
  return (
    <div className="card signup" role="dialog" aria-label={d.signupTitle}>
      <h2 style={{ fontSize: '1.1rem' }}>{d.signupTitle}</h2>
      {state === 'sent' ? (
        <p aria-live="polite">{d.signupSent}</p>
      ) : (
        <form onSubmit={submit}>
          <p className="muted">{d.signupText}</p>
          <label className="field">
            {d.email}
            <input type="email" name="email" required maxLength={254} autoComplete="email" />
          </label>
          <label className="field">
            {d.name}
            <input type="text" name="name" maxLength={120} autoComplete="name" />
          </label>
          <label className="field">
            {d.business}
            <input type="text" name="business" maxLength={120} autoComplete="organization" />
          </label>
          <label className="hp" aria-hidden="true">
            website
            <input type="text" name="website" tabIndex={-1} autoComplete="off" />
          </label>
          <label className="check">
            <input type="checkbox" name="consent" required />
            <span>{d.consent}</span>
          </label>
          <div aria-live="polite">{state === 'error' ? <p className="notice bad">{d.signupError}</p> : null}</div>
          <div className="row">
            <button className="btn small" type="submit" disabled={state === 'busy'}>
              {d.subscribe}
            </button>
            <button className="btn small secondary" type="button" onClick={later}>
              {d.later}
            </button>
          </div>
        </form>
      )}
      {state === 'sent' && (
        <button className="btn small secondary" type="button" onClick={() => setShow(false)}>
          {d.close}
        </button>
      )}
    </div>
  );
}
