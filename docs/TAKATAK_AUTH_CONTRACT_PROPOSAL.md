# Proposed master contract — TAKATAK-APP (not active)
Baseline master 5d564554. Existing scopes 1lv/on2go/foodhub must remain unchanged.
- Proposed scope takatak-app, dedicated server-only credential TAKATAK_APP_API_KEY (minimum 32 characters, provisioned by owner). Never reuse another scope.
- Allow OTP send/verify only after master approval. OTP identity is not tenant authorization.
- Require a master-authorized membership lookup binding verified identity to requested tenant and permitted actions; deny missing, revoked or ambiguous membership. Exact endpoint and response schema must be agreed with master maintainers before implementation.
- Satellite session must be server-issued, expiring and revocable; never trust browser tenant/subject headers.
- PostgreSQL context must be transaction-local, parameterized, and derived only from verified membership; rollback and release on errors. No direct master database access.
- Tests: wrong scope, absent/revoked membership, cross-tenant requests, expiry, rollback and pooled connection reuse.
- No activation, credential creation, merge or production migration authorized by this proposal.
