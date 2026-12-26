'use client';
import { useState } from 'react';

// Formulaire HTML ordinaire (fonctionne aussi sans JavaScript). Le bouton se désactive à l'envoi :
// un double clic rejouerait un jeton à usage unique et afficherait « lien invalide ».
export default function ConfirmForm({ action, token, label }: { action: string; token: string; label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <form method="post" action={action} onSubmit={() => setBusy(true)}>
      <input type="hidden" name="token" value={token} />
      <button className="btn" type="submit" disabled={busy}>
        {label}
      </button>
    </form>
  );
}
