// Run locally with node --import tsx. Never put a bot token in argv or a tracked file.
import { readFileSync } from "node:fs";
import { command, snowflake } from "../apps/api/src/services/discord-giveaway.js";

const [mode, guild, ...extra] = process.argv.slice(2);
const app = process.env.DISCORD_GIVEAWAY_APP_ID;
const key = process.env.DISCORD_GIVEAWAY_PUBLIC_KEY;
if (!app || !guild || !snowflake.safeParse(app).success || !snowflake.safeParse(guild).success ||
    extra.length || (mode !== "invite" && mode !== "register")) {
  throw new Error("Set DISCORD_GIVEAWAY_APP_ID and run invite GUILD_ID or register GUILD_ID.");
}
if (mode === "invite") {
  const query = new URLSearchParams({ client_id: app, scope: "bot applications.commands",
    integration_type: "0", permissions: "3072", guild_id: guild, disable_guild_select: "true" });
  console.log("https://discord.com/oauth2/authorize?" + query.toString());
} else {
  if (!key || !/^[a-f0-9]{64}$/i.test(key) || process.stdin.isTTY)
    throw new Error("Set DISCORD_GIVEAWAY_PUBLIC_KEY and pipe the staging bot token securely over stdin.");
  const token = readFileSync(0, "utf8").trim();
  if (!token || /\s/.test(token)) throw new Error("Missing or invalid token input.");
  async function discord(path: string, post = false) {
    const res = await fetch("https://discord.com/api/v10" + path, {
      method: post ? "POST" : "GET", headers: { Authorization: "Bot " + token, "Content-Type": "application/json" },
      redirect: "error", signal: AbortSignal.timeout(10000), ...(post ? { body: JSON.stringify(command) } : {}),
    });
    if (!res.ok) throw new Error("Discord HTTP " + res.status + ". Check the staging application, guild install and permissions.");
    return res.json();
  }
  const me = await discord("/applications/@me");
  if (me.id !== app || me.name !== "Raven Oracle Staging" || me.verify_key !== key.toLowerCase())
    throw new Error("Staging application identity mismatch. No command changed.");
  const path = "/applications/" + app + "/guilds/" + guild + "/commands";
  const current = await discord(path);
  if (!Array.isArray(current) || current.some(c => c.type === 1 && c.name === command.name && c.description !== command.description))
    throw new Error("Existing command conflict. Inspect this guild before proceeding.");
  const created = await discord(path, true);
  if (created.name !== command.name || created.guild_id !== guild || created.application_id !== app)
    throw new Error("Registration response mismatch. Inspect the guild commands.");
  console.log("Registered /giveaway in staging guild " + guild + " (command " + created.id + ").");
}
