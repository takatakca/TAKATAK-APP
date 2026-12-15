BEGIN;

-- TAKATAK-APP — 003 : file d'envoi de courriels (SMTP seulement), durable et réessayée.
-- Le destinataire, l'objet et le corps sont chiffrés ensemble (AES-256-GCM, lib/crypto.ts) :
-- un lien de confirmation n'est jamais lisible en clair dans la base.
-- 001 et 002 inchangées.

CREATE TABLE mail_outbox (
  id               bigserial PRIMARY KEY,
  kind             text NOT NULL CHECK (length(kind) BETWEEN 1 AND 60),
  payload_enc      text NOT NULL,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts         integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  last_error       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL))
);
CREATE INDEX mail_outbox_claim_idx ON mail_outbox (status, next_attempt_at);

COMMIT;
