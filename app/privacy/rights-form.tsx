'use client';
import { useState, type FormEvent } from 'react';
import { t, type Lang } from '@/lib/i18n';

export default function RightsForm({ lang }: { lang: Lang }) {
  const d = t(lang);
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState('busy');
    try {
      const res = await fetch('/api/privacy/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: f.get('email'), kind: f.get('kind'), details: f.get('details'), lang }),
      });
      setState(res.ok ? 'sent' : 'error');
    } catch {
      setState('error');
    }
  }
  if (state === 'sent') return <p className="notice" aria-live="polite">{d.rightsSent}</p>;
  return (
    <form className="card" onSubmit={submit}>
      <label className="field">
        {d.email}
        <input type="email" name="email" required maxLength={254} autoComplete="email" />
      </label>
      <label className="field">
        {d.rightsKind}
        <select name="kind" defaultValue="access">
          <option value="access">{d.kindAccess}</option>
          <option value="rectification">{d.kindRectification}</option>
          <option value="deletion">{d.kindDeletion}</option>
          <option value="withdrawal">{d.kindWithdrawal}</option>
          <option value="portability">{d.kindPortability}</option>
        </select>
      </label>
      <label className="field">
        {d.rightsDetails}
        <textarea name="details" rows={4} maxLength={2000} />
      </label>
      <div aria-live="polite">{state === 'error' ? <p className="notice bad">{d.rightsError}</p> : null}</div>
      <button className="btn" type="submit" disabled={state === 'busy'}>
        {d.rightsSubmit}
      </button>
    </form>
  );
}
