BEGIN;
CREATE TABLE privacy_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id text NOT NULL CHECK (length(tenant_id) BETWEEN 1 AND 200),
 subject_id text NOT NULL CHECK (length(subject_id) BETWEEN 1 AND 200),
 kind text NOT NULL CHECK (kind IN ('access','rectification','deletion','withdrawal','portability')),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reviewing','resolved','rejected')),
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 UNIQUE (tenant_id,id),
 CHECK ((status IN ('resolved','rejected')) = (resolved_at IS NOT NULL))
);
ALTER TABLE privacy_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE privacy_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY privacy_subject ON privacy_requests
 USING (tenant_id = nullif(current_setting('app.tenant_id',true),'') AND subject_id = nullif(current_setting('app.subject_id',true),''))
 WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id',true),'') AND subject_id = nullif(current_setting('app.subject_id',true),''));
CREATE TABLE privacy_notification_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id text NOT NULL,
 request_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
 sent_at timestamptz,
 FOREIGN KEY (tenant_id,request_id) REFERENCES privacy_requests(tenant_id,id) ON DELETE CASCADE,
 UNIQUE (request_id)
);
ALTER TABLE privacy_notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE privacy_notification_outbox FORCE ROW LEVEL SECURITY;
-- No application policy or grants for the outbox until the trusted worker role is defined.
COMMIT;
