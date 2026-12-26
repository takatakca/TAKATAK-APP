# DEPLOY — TAKATAK (`F4TMP23FM7K5M`)

**État au 2026-12-26 :** le serveur est dans `main` (PR #5, `a3e324b`). L'interface est dans la PR #6 (brouillon, `claude/loving-faraday-pwv6sh`), en attente d'approbation visuelle : **ne pas déployer sans elle**. Rien n'est déployé.
**Rien n'est LIVE** tant que les étapes 1 à 6 ne sont pas faites et que `GET {APP_BASE_URL}/api/health` ne répond pas **200** avec tous les contrôles à `true`.
Aucun secret ici : les noms de variables sont dans `.env.example`, les valeurs vont dans Coolify.

## Étapes réservées à Matt (dans l'ordre)

### 1. Adresse publique (décision)
- Proposition : `app.takatak.ca`. Ce nom n'a aucun enregistrement DNS aujourd'hui. `takatak.ca` est servi par un autre dépôt (takatak-v1).
- Une fois choisie : `APP_BASE_URL=https://app.takatak.ca` (https obligatoire, sans `/` final).

### 2. Fusion et branche à déployer
- Après approbation visuelle, fusionner la PR #6 (interface).
- Ou déployer d'abord la branche de travail en préproduction.

### 3. Coolify — base de données
- Nouvelle ressource **PostgreSQL 16**, dans le même projet et sur le même serveur que l'app. MongoDB est interdit.
- Copier l'URL de connexion interne dans `DATABASE_URL`.
- Les migrations s'appliquent seules au démarrage du conteneur (`scripts/migrate.mjs`, verrou consultatif, idempotent).

### 4. Coolify — application
- Nouvelle ressource : dépôt GitHub `takatakca/TAKATAK-APP`, branche `main`, **Build Pack : Dockerfile** (à la racine), port **3000**.
- Domaine : `https://app.takatak.ca`, avec un enregistrement DNS `A` vers l'adresse IP du serveur Coolify choisi.
- Cocher **Include Source Commit in Build** : la version servie apparaît dans `/api/health` et l'en-tête `X-TAKATAK-Release`.
- Health check Coolify : chemin `/api/health/live`.
- Variables : toutes celles de la section « Obligatoires » de `.env.example`.
  - `TOKEN_ENCRYPTION_KEY` : `openssl rand -base64 32`
  - `SESSION_SECRET` : `openssl rand -hex 32`
  - `ADMIN_PASSWORD_HASH` : `npm run hash-password -- '<mot de passe>'`, sur un poste de confiance
  - Ne jamais réutiliser une clé d'une autre app TAKATAK.
- Déployer.

### 5. Clover Developer Dashboard (app `F4TMP23FM7K5M`, compte 9KJ25ATT15TTW)
- [ ] Permissions en lecture seule : Merchant R · Inventory R · Orders R · Payments R.
- [ ] OAuth : URL de redirection `{APP_BASE_URL}/api/clover/connect/callback`. L'App Secret va dans `CLOVER_CLIENT_SECRET`.
- [ ] Webhooks : URL `{APP_BASE_URL}/api/clover/webhooks`.
  1. Clover envoie un code de vérification. Il s'affiche, chiffré au repos, dans `/admin` (connexion administrateur).
  2. Coller ce code dans le portail.
  3. Copier la valeur `X-Clover-Auth` dans `CLOVER_WEBHOOK_AUTH`, puis redéployer.
  4. Abonner les événements A, M, O, I et P.
- [ ] Facturation App Market : créer les 3 plans **Base 50 $/mois · Premium 100 $/mois · VIP 150 $/mois** (CAD), confirmés par Matt. `docs/listing/PACKAGE.md` propose 49 $ (non approuvé) : revérifier avant de créer les plans.
- [ ] Fiche marketplace, légaux et captures : depuis `docs/listing/`. Les politiques sont des **brouillons** : approbation juridique requise.

### 6. SMTP
- Fournir un compte SMTP : hôte, port, utilisateur, mot de passe et expéditeur, dans les variables `SMTP_*`.
- La file d'envoi est durable et chiffrée (`mail_outbox`). Elle reprend seule après une panne SMTP.

## Vérification après déploiement (sans secret)

```bash
curl -s https://app.takatak.ca/api/health
```

Résultat attendu : HTTP 200, `"status":"ready"`, la `release` égale au commit déployé, et `database`, `migrations`, `encryption_key`, `session_secret`, `clover`, `webhook_auth`, `smtp`, `admin` et `worker` tous à `true`.

- `GET /api/health/live` doit répondre 200 (vivacité seulement).
- Avec l'interface : page d'accueil FR/EN/ES, politique Loi 25 et formulaire de droits (`/` et `/privacy`).
- Liens des courriels : ouvrir le lien affiche un bouton ; rien n'est confirmé ni retiré avant le clic.
- Avec l'interface : bouton « Connecter Clover ». Le tableau de bord n'affiche que des données lues en lecture seule.
- Ne pas installer l'app sur un marchand réel sans le oui explicite de Matt.

## Déjà vérifié par les agents (preuves)

- Tests unitaires et PostgreSQL 16 : `npm test`, 67/67 en local (2026-12-26, PR #6) ; navigateur 4/4.
- RLS Loi 25 : `tests/privacy-rls.sql` passe après les migrations 001 → 003.
- Image Docker : sans configuration, `/api/health/live` répond 200, `/api/health` répond 503 et le processus tourne sous l'utilisateur 1001 (non root). Avec PostgreSQL 16 et des valeurs factices, `/api/health` répond 200, les 3 migrations s'appliquent une seule fois et le redémarrage n'en réapplique aucune. Ces contrôles sont rejoués par la CI « Docker ».

## Soumission Clover
- Soumettre pour révision seulement quand la fiche, les plans, l'installation sur le marchand de test et les tests ci-dessus sont verts, et après le oui explicite de Matt.
