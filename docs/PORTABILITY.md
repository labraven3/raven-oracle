# Raven Oracle portability runbook (no secrets in repo)
Goal: redeploy staging/production to a new AWS account if the current account is suspended.
## Architecture
- EC2 Ubuntu host, rootless Docker user raven-staging, compose in /opt/raven-staging/control (staging).
- Immutable images: ghcr.io/labraven3/raven-oracle-staging@sha256:<digest> (built by .github/workflows/staging-image.yml).
## Redeploy to new AWS account
1. Launch Ubuntu 24.04 EC2 (min 2GB RAM, 30GB disk), security group 22/80/443, allocate Elastic IP.
2. Install rootless Docker for user raven-staging; recreate /opt/raven-staging/{control,runtime,backups}.
3. Restore control/compose.yml + launch.sh from repo deploy/staging and backups; set approved-release.env APP_IMAGE/DB_IMAGE digests.
4. Create staging.env from inventory below (values from private vault only, mode 600).
5. Restore DB: pg_restore -U raven_staging -d raven_collab_staging <backup.dump>; verify /api/health.
6. Point DNS staging.ravenoracle.xyz A record to new Elastic IP; reissue TLS (Caddy/letsencrypt).
7. launch.sh pull && launch.sh stop; launch.sh up; verify health, login, dashboards, gate state.
## Credential inventory (names only; values in private vault mode 600)
- AWS root/IAM, GitHub owner, domain registrar/DNS, GHCR package access.
- STAGING_ORIGIN, STAGING_DB_PASSWORD, JWT_SECRET, DATABASE_URL.
- X_CLIENT_ID, X_CLIENT_SECRET, X_REDIRECT_URI; DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI, DISCORD_BOT_TOKEN.
- Email provider: SMTP_HOST/PORT/USER/PASS/FROM or RESEND_API_KEY (not configured on staging 2026-12-21).
- TURNSTILE_SECRET_KEY, RAVEN_CAPTCHA_SALT, SHORT_LINK_ANALYTICS_SALT, GOOGLE_SERVICE_ACCOUNT_JSON.
- Staging admin credential file /root/raven-staging-admin.txt; QA credentials /root/raven-6c (server-side only).
## Backups
- DB dump + approved-release.env copies under /opt/raven-staging/backups/; copy off-host to private vault regularly.

## Staging OAuth (verified 2026-12-21)
- Separate staging-only Discord and X apps; production untouched.
- staging.env holds DISCORD_* and X_* OAuth vars; values only in private vault.
- compose passes OAuth vars to api; api joins private+edge, db private-only.
