'use client';
import { useState } from 'react';
import { t, type Lang } from '@/lib/i18n';

// Bulle d'aide en bas à droite. Le corps de page garde 96 px de marge basse :
// la bulle ne recouvre aucun bouton.
export default function HelpBubble({ lang }: { lang: Lang }) {
  const [open, setOpen] = useState(false);
  const d = t(lang);
  return (
    <>
      {open && (
        <div className="card help-panel" role="dialog" aria-label={d.helpTitle}>
          <h2 style={{ fontSize: '1.1rem' }}>{d.helpTitle}</h2>
          <p>{d.helpQ1}</p>
          <p>{d.helpQ2}</p>
          <p>{d.helpQ3}</p>
          <p>
            <a href="/privacy">{d.rightsLink}</a>
          </p>
          <p className="muted">{d.helpContact}</p>
          <button type="button" className="btn small secondary" onClick={() => setOpen(false)}>
            {d.close}
          </button>
        </div>
      )}
      <button type="button" className="help-btn" aria-label={d.help} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        ?
      </button>
    </>
  );
}
