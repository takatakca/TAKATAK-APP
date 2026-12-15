# 2026-12-15 — TAKATAK-APP — tests unitaires + PostgreSQL du socle Clover

Signé : Taktak @ Claude (claude.ai, session https://claude.ai/code/session_01YAyd8sYY4KcCLsCZEPiwwb). Note ajoutée (append-only), aucun secret.

## AVANT (18:17 EST)
- Relu : PR #2 (tête be836bd, ouverte), branche `claude/charming-pascal-q0yl7n` poussée par l'autre session Claude Code (4ad0686 puis 253fecd, 13:15 EST), son STATUT du 2026-12-15 08:22 UTC.
- Elle a déjà livré callback OAuth v2, webhook idempotent, outbox SMTP (003), santé, inscription, droits Loi 25, interface FR/EN/ES. Ses prochaines étapes annoncées : tests, Dockerfile, CI.
- Pour ne rien dupliquer : mes versions locales du callback et du webhook sont mises de côté (git stash, rien supprimé) ; je n'apporte que les tests, par-dessus 253fecd, sur `claude/tests-socle-2026-12-15`.

## PENDANT
- `tests/unit/clover.test.ts` (13) : chiffrement AES-256-GCM et refus d'un chiffré altéré, scrypt, configuration LIVE (sandbox refusé), URL d'autorisation, échange du code, refus OAuth, analyse webhook, X-Clover-Auth en temps constant, pagination GET seulement, rafraîchissement forcé sur 401, données minimisées (aucun courriel client ni numéro de carte).
- `tests/integration/clover-db.test.ts` (6, PostgreSQL 16 réel) : migrations 001→003 puis seconde passe vide, RLS forcée de 001 intacte, jetons chiffrés au repos, **une seule rotation** du refresh token sous deux appels concurrents, marchand « à reconnecter » sur refus 401, webhook (code de vérification chiffré, 401 sans/avec mauvaise clé, 400 sur autre appId, `{received: 2, queued: 1}` puis `queued: 0` au rejeu, aucun marchand créé par un webhook), dédoublonnage de la file, purge à la désinstallation.
- `vitest.config.mts` (tests Playwright exclus), scripts `test` et `db:migrate`.
- `.github/workflows/tests.yml` (nouveau fichier ; `build.yml` intact) : postgres:16, migrations en deux passes, `tests/privacy-rls.sql` après 002+003, `npm test`.

## APRÈS (vérifié localement, PostgreSQL 16.15)
- `npm test` : 19/19 réussis ; séquence CI rejouée : migrations ×2, RLS OK, 19/19.
- `npm run typecheck` : OK.
- Résultat CI GitHub : voir la PR de cette branche.

## Exige Matt (inchangé)
Secrets de production Clover/SMTP/chiffrement dans Coolify, URL webhook et code de vérification au Developer Dashboard, déploiement Coolify, fusion des PR, validation juridique des politiques, montant du rabais nouveau client (absent des notes).
