// Gabarits de courriels (texte brut) FR / EN / ES.
import type { Lang } from '@/lib/i18n';

export function confirmSubscriptionMail(lang: Lang, link: string) {
  const m = {
    fr: ['Confirmez votre inscription — TAKATAK', `Bonjour,\n\nPour confirmer votre inscription aux nouvelles de TAKATAK, ouvrez ce lien puis cliquez le bouton de confirmation (valide 7 jours) :\n${link}\n\nSi vous n'avez rien demandé, ignorez ce message : aucune inscription ne sera active.\nRetrait du consentement en tout temps : ${link.split('/api/')[0]}/privacy\n\nTAKATAK · takatak.ca@gmail.com · +1 450-999-4999`],
    en: ['Confirm your subscription — TAKATAK', `Hello,\n\nTo confirm your subscription to TAKATAK news, open this link, then click the confirm button (valid 7 days):\n${link}\n\nIf you did not ask for this, ignore this message: no subscription will be active.\nWithdraw consent at any time: ${link.split('/api/')[0]}/privacy\n\nTAKATAK · takatak.ca@gmail.com · +1 450-999-4999`],
    es: ['Confirme su suscripción — TAKATAK', `Hola:\n\nPara confirmar su suscripción a las novedades de TAKATAK, abra este enlace y pulse el botón de confirmación (válido 7 días):\n${link}\n\nSi no lo solicitó, ignore este mensaje: ninguna suscripción quedará activa.\nRetirar el consentimiento en cualquier momento: ${link.split('/api/')[0]}/privacy\n\nTAKATAK · takatak.ca@gmail.com · +1 450-999-4999`],
  }[lang];
  return { subject: m[0], text: m[1] };
}

export function verifyRightsMail(lang: Lang, link: string) {
  const m = {
    fr: ['Vérifiez votre demande (Loi 25) — TAKATAK', `Bonjour,\n\nNous avons reçu une demande d'exercice de droits pour cette adresse. Pour la confirmer, ouvrez ce lien puis cliquez le bouton de confirmation (valide 24 heures) :\n${link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n\nResponsable de la protection des renseignements personnels : Pierre Lévesque · takatak.ca@gmail.com`],
    en: ['Verify your request (Law 25) — TAKATAK', `Hello,\n\nWe received a privacy rights request for this address. To confirm it, open this link, then click the confirm button (valid 24 hours):\n${link}\n\nIf you did not make this request, ignore this message.\n\nPrivacy officer: Pierre Lévesque · takatak.ca@gmail.com`],
    es: ['Verifique su solicitud (Ley 25) — TAKATAK', `Hola:\n\nRecibimos una solicitud de ejercicio de derechos para esta dirección. Para confirmarla, abra este enlace y pulse el botón de confirmación (válido 24 horas):\n${link}\n\nSi usted no la hizo, ignore este mensaje.\n\nResponsable de protección de datos: Pierre Lévesque · takatak.ca@gmail.com`],
  }[lang];
  return { subject: m[0], text: m[1] };
}

export function officerNotificationMail(r: { requestId: string; kind: string; lang: string; email: string; details: string | null }) {
  return {
    subject: `Demande Loi 25 vérifiée — ${r.kind} — ${r.requestId}`,
    text: `Demande vérifiée par courriel.\n\nIdentifiant : ${r.requestId}\nType : ${r.kind}\nLangue : ${r.lang}\nCourriel de la personne : ${r.email}\nPrécisions : ${r.details ?? '—'}\n\nDélai légal de réponse : 30 jours. Registre : table privacy_requests (statut pending).`,
  };
}
