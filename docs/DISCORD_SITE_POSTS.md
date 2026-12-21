# Site → Discord launch announcements

This opt-in staging pilot shares **an existing website giveaway**. It creates no Discord-native giveaway, entry, draw, prize or mint rights. The slash-command bot can keep running independently. Site publication, partner consent and allocation rules stay unchanged. No automatic post on launch, scheduling, page load or retry.

## Staging worker

Use the ordinary restricted staging release process. Verify backup, rollback manifest, control hashes, disk and guard before promotion. Use the tested digest for this commit and its additive migration. Preserve the tester gate position, collab flags, OAuth settings, existing secrets and network isolation. Stop on mismatches. The new feature defaults off.

Set these in the staging **API** environment. Use the approved project's Raven UUID from its project dashboard URL. Comma-separated approved IDs are supported. A project must be explicitly trusted to send to this destination. Do not put tokens in repository files, screenshots, command arguments, CI artifacts or the frontend.

```dotenv
DISCORD_SITE_POSTS_ENABLED=true
DISCORD_SITE_GUILD_ID=1011335031932866650
DISCORD_SITE_CHANNEL_ID=1086648477376856067
DISCORD_SITE_ROLE_ID=1011342116649193583
DISCORD_SITE_PROJECT_IDS=<approved-project-uuid>
```

The API reuses DISCORD_BOT_TOKEN and DISCORD_GIVEAWAY_APP_ID. DISCORD_GIVEAWAY_GUILDS must contain the destination. DISCORD_SITE_GUILD_ID can be omitted only for a single configured guild. If set, DISCORD_CLIENT_ID must match the app. The pilot needs RAVEN_STAGING_MODE=true and WEB_ORIGIN=https://staging.ravenoracle.xyz. Only COLLAB_PLANNING_ENABLED may be on among the collab flags. Campaign posting requires planning. The staging bot must be able to reach Discord over existing outbound HTTPS. Stop if that is unavailable. Incoming interaction delivery alone does not establish outbound access.

### Discord permissions

Under RAVEN LABS → #atlas-giveways → Edit Channel → Permissions, inspect the staging bot's effective **View Channel**, **Send Messages** and **Embed Links** permissions. Verify the destination role is Verified Raven. The role was reported as non-mentionable. The bot must have effective **Mention @everyone, @here, and All Roles** in that channel to notify a restricted role, or the role must already be mentionable. The app performs read-only permission checks and refuses to send on failure. It never grants permissions or changes roles.

**Do not widen permissions without the server owner's explicit decision.** A channel-only override is broader than one role. Making a role mentionable also permits other members to ping it. A dedicated opt-in test role and private test channel are safer for rehearsal. Never grant Administrator for this. The outgoing allowed_mentions explicitly permits just the configured role and suppresses all automatic parsing. Individual Discord notification settings still apply.

## Operator and QA

1. Start with an approved project and active founder. If a collab workspace exists, only its current FOUNDER or CM can post. Without a workspace only the submitting owner who created the raffle can share it. Other projects, auditors, collectors, guests and suspended users cannot post.
2. Open `/dashboard/projects/PROJECT_ID` and publish a staging raffle with start time in the past, future end and valid tasks. Direct creation and draft publication both lead back to the project's Discord panel when enabled. Opening the panel does not post. Scheduled giveaways must actually become ACTIVE first.
3. A CM can open `/collabs/workspace?projectId=PROJECT_ID`. Select the raffle or an open whitelist campaign. Campaigns require a founder reservation, valid partner acceptance, matching verified community server and current registration window. Scheduled collector previews are excluded. New projects and memberships still use the normal approval process.
4. Choose **Preview Discord post**. Verify host, title, description, type, spots, local deadline, network, requirements, channel and role. For a restricted role without permission expect a clear block and zero messages. Cancel and verify zero messages. A preview only reads Discord metadata.
5. Only with permission to notify the actual audience, choose **Post to Discord** once. Confirm one staging announcement, one targeted role and two links. **View Giveaway** opens the canonical website page. **Join Giveaway** opens its entry section. Neither link enters the visitor. Sign-in, eligibility, wallet and task checks remain on Raven. Verify the real role mention and both destinations on desktop and mobile. Never test-ping a live member role without approval.
6. Refresh and revisit as the other authorized role. Confirm the posted status and that the send action is gone. No changes to Discord-native entries or site eligibility should occur. Record redacted proof and the message ID. Do not claim real delivery from automated fixtures.

## Delivery and recovery

The authenticated API lists choices at `GET /api/discord/site-posts/:projectId`. GET on the same path with `/:kind/:sourceId` previews a raffle or campaign. POST there accepts only the reviewed digest from the staging origin. The server rechecks project access, lifecycle, Discord bot identity, guild, channel, effective permissions, role and content. Legacy user-selected promotion destinations are disabled on staging.

The database commits a unique claim per source before the remote write. Discord's enforced nonce adds short-term deduplication. SENT and prior legacy posts are never resent. A definite Discord rejection (400, 401, 403, 404, 429) allows a fresh preview after correction. A timeout, ambiguous response or crash leaves UNKNOWN or PENDING. Check the channel and DiscordSitePost / AuditLog history. Never delete a claim or retry a possibly delivered ping. No background resend. This favors avoiding double notifications over guaranteed delivery. A successful API response confirms message creation, not that a member saw a notification.

Disable with DISCORD_SITE_POSTS_ENABLED=false and restart through the approved staging launcher. Check endpoint 404, OAuth, health and existing slash commands. Restore the prior pinned release and reviewed controls if needed. Keep the additive table and audit history.

[Discord Create Message and allowed mentions](https://docs.discord.com/developers/resources/message) · [Permission hierarchy](https://docs.discord.com/developers/topics/permissions) · [Link buttons](https://docs.discord.com/developers/components/reference)
