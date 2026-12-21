# Raven Discord giveaways · staging pilot

A staging test giveaway runs entirely in an approved Discord server's text or announcement channel. It grants no mint rights, roles, rewards or allowlist allocations. The bot uses Discord HTTP interactions. No Gateway worker, privileged intents, background scheduler, paid service or outbound API network access is required at runtime. Existing Discord OAuth, protected campaigns and the separate publisher bot token remain unchanged.

## Enable one test server

1. In the [Discord Developer Portal](https://discord.com/developers/applications), select **Raven Oracle Staging**. Check that this is the staging OAuth client. Under General Information copy **Application ID** and **Public Key**. Record any existing Interactions Endpoint URL. Stop if another integration owns it. The OAuth redirect URI is a different setting and must stay intact.
2. Under Installation enable Guild Install with `bot` and `applications.commands`, **View Channels** and **Send Messages** only. Leave privileged intents off. No Administrator, Manage Roles, Manage Messages or Message Content access. Under Bot, Public Bot must permit the installer if another server manager will authorize it. A private app can first be tested by its owner in their own server. Installing in an unapproved guild does not enable commands there.
3. In Discord enable User Settings → Advanced → Developer Mode. Right-click the test server → Copy Server ID. Choose a private test channel. Give Raven View Channel and Send Messages there and members Use Application Commands. Server managers with Manage Server or Administrator can create, end and reroll. Other members can enter and request proof. Managers should use staging test prizes only.
4. Worker first runs the existing pinned staging preflight, fresh verified DB backup and rollback checks against the **current** release and controls. Stop on any mismatch. Promote only the tested immutable digest with the additive migration. The default endpoint is disabled (404). To opt in, review a minimal diff under the active staging compose file's `services.api.environment` preserving all other controls, then include it in the approved staging promotion. Use these public values only, quoted as strings.

```yaml
DISCORD_GIVEAWAYS_ENABLED: "true"
DISCORD_GIVEAWAY_APP_ID: "APPLICATION_ID"
DISCORD_GIVEAWAY_PUBLIC_KEY: "64_HEX_CHARACTERS"
DISCORD_GIVEAWAY_GUILDS: "SERVER_ID"
```

Use comma-separated server IDs for more approved servers. Keep staging mode true, origin exactly `https://staging.ravenoracle.xyz`, and every collab flag except planning off. If configured, DISCORD_CLIENT_ID must match. Keep the tester gate as-is. The launcher uses a restricted environment. Do not append lines to its secrets file, replace the host compose with a repository copy, disable checksum checks or expose the API port. Record and independently verify the new control hash and image digest for the next preflight. Retain the original controls and release manifest for rollback.

5. Verify API, web, DB and migration health. With the feature on, an unsigned `POST` of JSON `{"type":1}` to `https://staging.ravenoracle.xyz/api/discord/interactions` must return 401. A redirect, login screen, 404 or 200 is a stop. Under General Information set **Interactions Endpoint URL** to that URL and save. Discord must complete its real signature and PING check. Never bypass signature validation or the tester gate to pass this step.
6. In a trusted local checkout of this exact commit with Node 24, Python 3 and `npm ci` completed, set the three public identifiers and generate the invite.

```sh
export DISCORD_GIVEAWAY_APP_ID='APPLICATION_ID'
export DISCORD_GIVEAWAY_PUBLIC_KEY='PUBLIC_KEY'
GUILD='SERVER_ID'
node --import tsx scripts/discord-giveaway-setup.mts invite "$GUILD"
```

Open the printed Discord URL as the target server's manager. Confirm the staging app, correct server and just the two permissions. Authorize. The invite needs no token. Raven may appear offline because there is no Gateway connection.

7. The staging app owner runs registration locally once for each installed server. Retrieve the **Bot token** from secure storage. If no token is available and this staging bot has no other consumers, use Bot → Reset Token in the staging app. A reset invalidates the previous token. Keep it in a password manager, never in chat, GitHub, logs, screenshots, shell arguments or the staging server. Do not use the OAuth client secret. From an interactive terminal run this and paste at the hidden prompt.

```sh
python3 -c 'import getpass,sys; sys.stdout.write(getpass.getpass("Staging bot token: "))' | node --import tsx scripts/discord-giveaway-setup.mts register "$GUILD"
```

The helper checks the application's ID, exact staging name and public key with Discord before registering the one guild command. It refuses a conflicting description. It never bulk-syncs or publishes global commands. Expect a guild ID and command ID. Repeat invite and registration for each approved server. Never give another server's manager the token.

## Real Discord rehearsal

- Manager runs `/giveaway create prize:Test print minutes:2 winners:1 role:@Testers days:0` by selecting the role in Discord. Save the ID and original commitment. Duration is 1–10,080 minutes. Winners are capped at 10. Optional membership age is 0–365 full days **at opening**. Use simple text without mentions, code blocks or line breaks.
- Two different non-host test members enter using **Enter giveaway** or `/giveaway enter id:ID`. Each gets a private random ticket. Repeat entry returns the same ticket. Reject host, missing role, pending screening, bot, missing join date or insufficient membership. Role is evaluated at entry from the signed Discord member data. No later membership refresh. One Discord account does not prove one human. No wallet, X, humanity or Discord community ownership verification.
- Try manager commands as a member, an early end, a different channel and a second server. Expect private denials. Entries close at the posted deadline even if no manager is online. The original post stays visible. After closing a manager runs `/giveaway end id:ID` in that channel. Expect a public result or explicit empty draw. Repeating end cannot draw again.
- Use **Results & proof** or `/giveaway proof id:ID`. Copy the summary. Add `page:1` and subsequent pages for 40 anonymous tickets each. Users can retrieve their ticket again with enter. Winner IDs and winning tickets are visible. Responses suppress notification mentions.
- For a declined test win, copy the original winner's Discord user ID and run `/giveaway reroll id:ID winner:USER_ID reason:Declined the prize`. Expect the next ranked unused alternate and a public reason and actor. Each original winner may be replaced once. Replacements cannot be rerolled. Proof pages following the ticket pages contain the ordered replacement records.
- Report the tested digest, Discord endpoint save result, redacted invite permissions, server/channel isolation, command and button results, receipt verification and health. Do not share tokens, private tickets or personal account data. Local fixtures and CI alone do not establish real Discord delivery.

## Replay a receipt independently

Save the summary's exact JSON terms array and revealed seed, the **opening post's** commitment, the end post's snapshot and the full ticket list. Use only ticket strings for the winners in announced order. Supply each replacement as an object with `prior` and `next` ticket strings in reroll order. The input JSON fields are `terms`, `seed`, `commitment`, `snapshot`, `tickets`, `winners`, `replacements`. Run locally without a network connection.

```sh
node scripts/discord-giveaway-verify.mjs < receipt.json
```

The verifier uses UTF-8 JSON.stringify arrays and SHA-256 in lowercase hex. The opening hash covers the versioned terms followed by a random 32-byte seed. Snapshot hashes the pair of opening hash and sorted ticket array. Rank ascending by the hash of [seed, snapshot, ticket], breaking ties by ticket. Original winners come first, then alternates. Check your ticket appears and compare every public replacement with the supplied records.

This checks reproducibility against published inputs. It cannot prove that every eligible person was included, the private ticket-to-account mapping, the truth of a reroll reason or operator independence. Raven controls seed generation, ticket issuance, storage and availability. A manager can decline to publish or delete a post. Use only for low-volume staging exercises. No independent randomness beacon or signed external witness is claimed.

## Limits and recovery

The existing global write rate limit also applies to Discord, including shared proxy IPs. Maximum 1,000 tickets per draw. Database operations use a short transaction and a row lock to fit Discord's three-second initial response window. Under contention a request may fail. Check proof or retrieve your ticket before retrying. Avoid repeating create if the public response was lost. The server stores Discord IDs, tickets, terms and draw history in four isolated tables. Processed interaction IDs are trimmed on later creates after 24 hours. Never log signed bodies or interaction tokens. Set a staging data retention window with test participants before starting.

To disable, restore the saved endpoint setting, remove the test guild integration if dedicated to this pilot and restore the previous approved API environment or set the feature flag false. Check 404 and existing OAuth and health. For release rollback restore the previous pinned staging manifest and reviewed controls with the existing restricted launcher. Leave additive tables in place. No destructive down migration. Do not touch production or enable collab enforcement.

[Discord interactions](https://docs.discord.com/developers/interactions/receiving-and-responding) · [Commands](https://docs.discord.com/developers/interactions/application-commands) · [Permissions](https://docs.discord.com/developers/topics/permissions)
