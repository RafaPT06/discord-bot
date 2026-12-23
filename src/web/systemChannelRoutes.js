const { requireToken } = require("./apiAuth");
const { resolveGuild } = require("./guildContext");
const { canRunCommand } = require("../services/commandPerms");
const { readSystemDestinations } = require("../services/panelDiagnostics");
const { destinationSpec, setSystemDestination, changeFeedLevel, SystemSettingsError, snowflake } = require("../services/systemChannelSettings");

async function requireCommandAccess(guild, actorId, command) {
  if (!snowflake(actorId)) throw new SystemSettingsError("Invalid dashboard identity.", 403);
  const owner = Boolean(process.env.OWNER_ID && actorId === process.env.OWNER_ID);
  let member;
  if (!owner) {
    // Re-fetch the actual Discord member; never accept roles, owner status or
    // permission bits from the browser or a stale OAuth guild listing.
    try { member = await guild.members.fetch({ user: actorId, force: true }); }
    catch { throw new SystemSettingsError("Could not verify current Discord membership.", 403); }
    if (!member?.permissions?.has("ManageGuild")) throw new SystemSettingsError("Manage Server permission is required.", 403);
  }
  const interaction = { guildId: guild.id, user: { id: actorId }, member, memberPermissions: member?.permissions };
  if (!await canRunCommand(interaction, command)) throw new SystemSettingsError("Discord command permissions do not allow this change.", 403);
}

function registerRoutes(app) {
  app.put("/api/guilds/:guildId/system-destinations/:key", requireToken, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const guild = resolveGuild(req, res);
    if (!guild) return;
    try {
      const key = req.params.key;
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body) || body.demo === true) throw new SystemSettingsError("Invalid settings request.");
      let outcome, destinationKey;
      if (key === "feed-level") {
        if (![1, 2, 3].includes(body.level)) throw new SystemSettingsError("Feed level must be 1, 2 or 3.");
        await requireCommandAccess(guild, body.actorId, "feed_level");
        outcome = await changeFeedLevel(guild.id, body.level, { source: "website" });
        destinationKey = "feed";
      } else {
        const spec = destinationSpec(key);
        if (body.channelId !== null && !snowflake(body.channelId)) throw new SystemSettingsError("Invalid channel ID.");
        await requireCommandAccess(guild, body.actorId, body.channelId === null ? spec.reset : spec.set);
        outcome = await setSystemDestination(guild, key, body.channelId, { source: "website" });
        destinationKey = key;
      }
      // A completed mutation must remain successful even if the follow-up
      // read or audit insert is unavailable. The UI can request fresh data.
      const destinations = await readSystemDestinations(guild.id).catch(() => []);
      const destination = destinations.find(row => row.key === destinationKey) || null;
      return res.json({ ok: true, guildId: String(guild.id), destination, auditRecorded: outcome.auditRecorded === true });
    } catch (err) {
      if (err instanceof SystemSettingsError) return res.status(err.statusCode).json({ ok: false, error: err.message });
      return res.status(503).json({ ok: false, error: "Could not update system settings. Refresh before retrying." });
    }
  });
}

module.exports = { registerRoutes };
