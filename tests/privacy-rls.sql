\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE privacy_test_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO privacy_test_app;
GRANT SELECT ON privacy_requests TO privacy_test_app;
GRANT INSERT (tenant_id,subject_id,kind) ON privacy_requests TO privacy_test_app;
INSERT INTO privacy_requests(tenant_id,subject_id,kind) VALUES ('a','one','access'),('a','two','access'),('b','one','access');
SET LOCAL ROLE privacy_test_app;
DO $$ BEGIN
 IF (SELECT count(*) FROM privacy_requests) <> 0 THEN RAISE EXCEPTION 'missing context leaked'; END IF;
END $$;
SELECT set_config('app.tenant_id','a',true),set_config('app.subject_id','one',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM privacy_requests) <> 1 THEN RAISE EXCEPTION 'isolation failed'; END IF;
 INSERT INTO privacy_requests(tenant_id,subject_id,kind) VALUES ('a','one','deletion');
 BEGIN
 INSERT INTO privacy_requests(tenant_id,subject_id,kind) VALUES ('b','one','access');
 RAISE EXCEPTION 'cross tenant insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 INSERT INTO privacy_requests(tenant_id,subject_id,kind) VALUES ('a','two','access');
 RAISE EXCEPTION 'cross subject insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 UPDATE privacy_requests SET status='reviewing';
 RAISE EXCEPTION 'status update allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM 1 FROM privacy_notification_outbox;
 RAISE EXCEPTION 'outbox access allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
\echo PostgreSQL isolation checks passed
