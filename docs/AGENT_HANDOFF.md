# TAKATAK-APP — relève technique

> **2026-12-26 :** socle serveur fusionné (PR #5). Interface dans la PR #6, brouillon : attente de l'approbation visuelle et de la décision de prix (voir la dernière entrée de `WORKLOG.md` et `DEPLOY.md`). Le texte ci-dessous décrit l'état du 5 décembre.

Date : 2026-12-05 (Montréal)  
Agent : Taktak  
Branche de travail : codex/takatak-app-live-audit-2026-12-05  
Branche de référence : main @ 13c4cc3d955b108a4dfa82611b5188b2fa1a002a

## État de départ vérifié

- Dépôt public : https://github.com/takatakca/TAKATAK-APP
- Aucune PR ouverte et aucune issue ouverte au début de cette reprise.
- Dernier commit de main : 13c4cc3d955b108a4dfa82611b5188b2fa1a002a (merge de la PR #1, correction documentaire du 2026-11-28).
- Application Clover : ID F4TMP23FM7K5M. Statut portail CONTRADICTOIRE : README.md / config/app.config.json indiquent « draft »; une note Drive du 2026-11-13 (« Clover — JOURNAL — TWILO — M-21 M-22 », document 1uhhRRwR2xsjHI7fUSdJRDW4iW-NfY4Uh) affirme que les 11 fiches, TAKATAK incluse, ont été soumises le 2026-11-10 et étaient « SUBMITTED + PENDING review ». Aucun accès au portail Clover n'a permis de trancher : statut réel à vérifier dans le portail avant tout changement.
- Le dépôt ne contient que le scaffold initial de 15 fichiers et des corrections documentaires. Aucun package.json, lockfile, configuration de build, interface de tableau de bord, schéma de base de données, migration ou workflow CI/CD n'est présent dans l'arbre actuel.
- L'identité et les autorisations visées sont Merchant Read, Inventory Read, Orders Read et Payments Read. Garder le périmètre en lecture seule.

## Constats bloquants — ne pas annoncer LIVE

1. `app/api/clover/connect/start/route.ts` génère un state aléatoire sans le lier à une session ni le persister; PKCE et contrôle des rôles sont explicitement TODO.
2. `app/api/clover/connect/callback/route.ts` lit le code OAuth mais n'effectue aucun échange de jeton et n'enregistre aucun marchand. La réponse actuelle `{ ok: true, todo: ... }` n'est pas une connexion réussie.
3. `app/api/clover/webhooks/route.ts` journalise seulement la réception du verificationCode sans exposer un processus de validation opérationnel; le dispatch d'événements est TODO. Vérifier le mécanisme d'activation Clover avant toute mise en service.
4. `lib/clover/config.ts` lit les variables d'environnement, mais aucune persistance PostgreSQL, aucun chiffrement de jetons, aucune isolation client/marque et aucune migration ne sont fournis.
5. L'arbre ne contient aucune interface utilisateur pour le tableau de bord, aucun manifeste de dépendances ou scripts de tests, ni pipeline CI.
6. DEPLOY.md décrit encore des actions manuelles au portail : OAuth redirect URI, webhook URL/événements, plans et soumission. Rien ne prouve qu'elles sont faites.
7. Le package de listing est un brouillon de préparation et contient des décisions non approuvées. Le README/config proposent Base 50 / Premium 100 / VIP 150 CAD; le PACKAGE propose 49 CAD/mois par espace et indique que ce prix n'est pas approuvé. Une note Drive du 2026-11-13 confirme que les noms de plans Base/Premium/VIP à 50/100/150 CAD étaient la doctrine des fiches et affirme que les plans avaient été soumis. Ne modifier aucun prix ou plan sans vérifier le portail et obtenir la décision explicite de Matt.
8. Le registre transmis indique que l'annonce publicitaire est en brouillon. Ne pas la publier ni l'envoyer.

## Règles d'exécution

- Aucun achat, abonnement ou frais.
- Aucun envoi externe / soumission Clover / publication publicitaire sans approbation explicite de Matt pour l'item concerné.
- Ne jamais lire, écrire, remplacer, expirer ou renouveler une clé Stripe existante.
- PostgreSQL auto-hébergé sur Coolify; MongoDB interdit.
- SMTP seulement pour les courriels.
- Secrets uniquement dans le coffre / variables serveur; jamais dans GitHub ou Drive.
- Ne pas installer l'application sur un marchand réel ni effectuer de transaction.
- Ne pas demander des permissions Clover d'écriture; garder la lecture seule.
- Ne jamais déclarer une fonctionnalité LIVE sans preuve de production indépendante.

## Plan ordonné

1. Obtenir les notes Clover spécifiques au dépôt et les décisions de Matt; distinguer le projet TAKATAK-APP du projet ON2GO-CLOVER et de takatak-v1.
2. Définir l'architecture minimale de l'application web (runtime, UI, auth, tenancy, PostgreSQL, migrations, secrets, logs).
3. Implémenter le tableau de bord agence/marque avec cloisonnement strict client/marque/emplacement.
4. Implémenter OAuth Clover sécurisé (state lié à la session, PKCE si requis par le flux retenu, validation redirect URI, échange de code, stockage chiffré et rotation selon le contrat Clover).
5. Implémenter webhooks idempotents, authentification vérifiée, vérification initiale selon la procédure Clover, file/traitement robuste et journalisation sans secrets.
6. Implémenter lectures Merchant / Inventory / Orders / Payments avec pagination, limites, erreurs et isolation par marchand.
7. Ajouter migrations PostgreSQL, tests unitaires/intégration, contrôles de sécurité, build et CI.
8. Déployer via Coolify seulement après préparation technique et avec les variables LIVE fournies par le propriétaire; vérifier le SHA servi, health, persistance après redémarrage et flux réels autorisés.
9. Préparer captures, listing et conformité; obtenir les décisions de Matt; soumission uniquement après son oui explicite.

## Écart Drive / GitHub à résoudre

- Drive « 2026-11-13 — Clover — JOURNAL — TWILO — M-21 M-22 » indique 11/11 fiches SUBMITTED + PENDING review depuis le 2026-11-10 et classe TAKATAK comme scaffold, pas testable.
- GitHub README et config disent encore portalStatus draft. Le PACKAGE du dépôt est un brouillon de préparation, et son statut n'est pas une preuve de statut portail.
- Une note Drive du 2026-10-28 indique que TAKATAK-APP n'était pas créé à cette date; le dépôt a ensuite été créé et initialisé le 2026-10-29. Cet historique explique les anciens documents mais ne prouve pas l'état portail actuel.
- Conclusion : ne pas modifier la fiche, les plans, le statut ou les annonces au portail avant lecture directe du compte Clover par le propriétaire ou accès autorisé.

## Preuves inspectées

- README.md, DEPLOY.md, .env.example
- config/app.config.json
- app/api/clover/connect/start/route.ts
- app/api/clover/connect/callback/route.ts
- app/api/clover/webhooks/route.ts
- lib/clover/config.ts
- docs/listing/PACKAGE.md et docs/listing/video-script.md
- docs/legal/*

Aucune commande de build ou de test n'a été exécutée : le dépôt ne contient pas de manifeste de dépendances ni de scripts. Aucune configuration Coolify ni variable secrète n'a été consultée. Aucune modification d'environnement, d'identifiants, de portail Clover ou de publication n'a été effectuée.

— signé : Taktak · 2026-12-05

## Mise à jour — CI finale et audit Loi 25
2026-12-07 — CI finale b5145637 : push 47797011082 et PR 47797024413 success, job 146553237389 installation npm ci, typecheck, build et artefact success. SHA256 recalculé sur contenu GitHub du lockfile : 23c99f6bfb4f8b227034c5996b1341afd9c6f82e31fb73c521f9854435e98222, identique à la note antérieure; 40066 octets, 73 entrées. Comparaison GitHub : b5145637 est 3 commits devant 0b3a6b9, 0 derrière; PR #2 brouillon, branche codex/takatak-app-live-audit-2026-12-05, main 13c4cc3 inchangé. Audit Loi 25 statique : politiques FR/EN brouillons, responsable non renseigné, ES absent, aucun lien global, consentement et exercice des droits non implémentés, layout FR fixe, inscription et aide absentes. Health code 503 volontaire, aucune preuve LIVE. Prochaine étape politiques FR/EN/ES avec Pierre Lévesque, sélecteur et consentement préalable, puis registre PostgreSQL des droits et SMTP; confirmer entité, adresse, fournisseurs, rétention et contact responsable avant publication. Aucun merge, déploiement, activation ou courriel.
