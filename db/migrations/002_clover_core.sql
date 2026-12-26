BEGIN;

-- TAKATAK-APP — 002 : cœur Clover, sessions, inscriptions (PostgreSQL 16, Coolify).
-- Par-dessus 001_privacy_requests.sql (registre des droits, RLS) — 001 inchangée.
-- MongoDB interdit.
-- Aucune donnée client final (consommateur) n'est stockée : seulement les
-- données d'exploitation Clover en lecture (articles, commandes, paiements,
-- remboursements) et les comptes/inscriptions du service.

CREATE TABLE workspaces (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('client', 'brand', 'location')),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  parent_id   uuid REFERENCES workspaces(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspaces_parent_idx ON workspaces (parent_id);

-- Un marchand Clover = un établissement, rattaché à UN espace.
CREATE TABLE merchants (
  merchant_id               text PRIMARY KEY,
  workspace_id              uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  link_status               text NOT NULL DEFAULT 'auto' CHECK (link_status IN ('auto', 'confirmed')),
  name                      text,
  city                      text,
  region                    text,
  country                   text,
  timezone                  text NOT NULL DEFAULT 'America/Toronto',
  currency                  text NOT NULL DEFAULT 'CAD',
  status                    text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected', 'uninstalled')),
  access_token_enc          text,
  access_token_expires_at   timestamptz,
  refresh_token_enc         text,
  refresh_token_expires_at  timestamptz,
  plan_name                 text,
  plan_status               text,
  plan_checked_at           timestamptz,
  last_sync_at              timestamptz,
  last_sync_ok              boolean,
  last_sync_error           text,
  connected_at              timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX merchants_workspace_idx ON merchants (workspace_id);

-- État OAuth : lié au navigateur (nonce en témoin) et à usage unique.
CREATE TABLE oauth_states (
  state_hash          text PRIMARY KEY,
  nonce_hash          text NOT NULL,
  code_verifier_enc   text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL
);

CREATE TABLE sessions (
  id_hash       text PRIMARY KEY,
  role          text NOT NULL CHECK (role IN ('merchant', 'admin')),
  admin_email   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);

CREATE TABLE session_merchants (
  session_hash  text NOT NULL REFERENCES sessions(id_hash) ON DELETE CASCADE,
  merchant_id   text NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
  added_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_hash, merchant_id)
);

-- Code de vérification du webhook (premier POST de Clover), chiffré,
-- affiché à l'administrateur pour le coller au Developer Dashboard.
CREATE TABLE webhook_verifications (
  id           bigserial PRIMARY KEY,
  code_enc     text NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE webhook_events (
  id            bigserial PRIMARY KEY,
  merchant_id   text NOT NULL,
  object_id     text NOT NULL,
  event_type    text NOT NULL,
  ts            bigint NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  UNIQUE (merchant_id, object_id, event_type, ts)
);

-- File de travaux PostgreSQL (pas de Redis requis).
CREATE TABLE jobs (
  id           bigserial PRIMARY KEY,
  kind         text NOT NULL,
  merchant_id  text,
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key   text,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed')),
  attempts     integer NOT NULL DEFAULT 0,
  run_after    timestamptz NOT NULL DEFAULT now(),
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX jobs_dedupe_active_idx ON jobs (dedupe_key) WHERE status IN ('pending', 'running');
CREATE INDEX jobs_claim_idx ON jobs (status, run_after);

CREATE TABLE clover_items (
  merchant_id     text NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
  item_id         text NOT NULL,
  name            text,
  price_cents     bigint,
  available       boolean,
  hidden          boolean,
  track_stock     boolean,
  stock_quantity  numeric,
  deleted         boolean NOT NULL DEFAULT false,
  modified_at     timestamptz,
  synced_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, item_id)
);

CREATE TABLE clover_orders (
  merchant_id    text NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
  order_id       text NOT NULL,
  total_cents    bigint,
  state          text,
  payment_state  text,
  created_at     timestamptz NOT NULL,
  modified_at    timestamptz,
  deleted        boolean NOT NULL DEFAULT false,
  synced_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, order_id)
);
CREATE INDEX clover_orders_created_idx ON clover_orders (merchant_id, created_at);

CREATE TABLE clover_payments (
  merchant_id   text NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
  payment_id    text NOT NULL,
  order_id      text,
  amount_cents  bigint NOT NULL DEFAULT 0,
  tip_cents     bigint NOT NULL DEFAULT 0,
  tax_cents     bigint NOT NULL DEFAULT 0,
  result        text,
  created_at    timestamptz NOT NULL,
  synced_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, payment_id)
);
CREATE INDEX clover_payments_created_idx ON clover_payments (merchant_id, created_at);

CREATE TABLE clover_refunds (
  merchant_id   text NOT NULL REFERENCES merchants(merchant_id) ON DELETE CASCADE,
  refund_id     text NOT NULL,
  payment_id    text,
  amount_cents  bigint NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL,
  synced_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, refund_id)
);
CREATE INDEX clover_refunds_created_idx ON clover_refunds (merchant_id, created_at);

-- Inscriptions (pop-up) — consentement explicite, double confirmation.
CREATE TABLE subscribers (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email                 text NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  name                  text,
  business_name         text,
  lang                  text NOT NULL CHECK (lang IN ('fr', 'en', 'es')),
  marketing_consent     boolean NOT NULL DEFAULT false,
  consent_version       text NOT NULL,
  consent_at            timestamptz,
  offer_snapshot        jsonb,
  confirm_token_hash    text,
  confirmed_at          timestamptz,
  withdrawn_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX subscribers_email_lower_idx ON subscribers (lower(email));

-- Vérification par courriel des demandes Loi 25 (accès, rectification,
-- suppression, retrait). Le registre officiel reste privacy_requests (001,
-- RLS par tenant/sujet) ; cette table ne garde que le lien de vérification.
CREATE TABLE privacy_verifications (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id    uuid NOT NULL,
  tenant_id     text NOT NULL,
  subject_id    text NOT NULL,
  email         text NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('access', 'rectification', 'deletion', 'withdrawal', 'portability')),
  token_hash    text NOT NULL UNIQUE,
  lang          text NOT NULL DEFAULT 'fr' CHECK (lang IN ('fr', 'en', 'es')),
  details       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  verified_at   timestamptz,
  completed_at  timestamptz,
  expires_at    timestamptz NOT NULL
);

-- Limitation de débit (formulaires publics, connexion admin) — empreinte, pas d'IP en clair.
CREATE TABLE rate_events (
  id          bigserial PRIMARY KEY,
  bucket      text NOT NULL,
  key_hash    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_events_lookup_idx ON rate_events (bucket, key_hash, created_at);

-- Journal d'audit (jamais de secret ni de jeton).
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  actor       text NOT NULL,
  action      text NOT NULL,
  target      text,
  meta        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMIT;
