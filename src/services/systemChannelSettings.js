const { pool } = require("../db/pool");
const { setFeedChannel, resetFeedChannel, setFeedLevel } = require("./feed");
const { addPanelEvent } = require("./panelEvents");
const { SYSTEM_DESTINATIONS } = require("./panelDiagnostics");

const DESTINATIONS = Object.freeze({
  deploy: { set: "set_deploy_channel", reset: "reset_deploy_channel", event: "deploy_channel_changed" },
  roblox: { set: "set_roblox_alert_channel", reset: "reset_roblox_alert_channel", event: "roblox_channel_changed" },
  errors: { set: "set_error_alert_channel", reset: "reset_error_alert_channel", event: "error_channel_changed" },
  feed: { set: "set_feed_channel", reset: "reset_feed_channel", event: "feed_channel_changed" },
});

class SystemSettingsError extends Error {
  constructor(message, statusCode = 400) { super(message); this.statusCode = statusCode; }
}
const snowflake = value => typeof value === "string" && /^\d{15,25}$/.test(value);

function destinationSpec(key) {
  if (!Object.hasOwn(DESTINATIONS, key)) throw new SystemSettingsError("Unknown system destination.");
  return { ...DESTINATIONS[key], table: SYSTEM_DESTINATIONS.find(row => row.key === key).table };
}

async function validateChannel(guild, key, channelId, { allowFeedAnnouncement = false } = {}) {
  if (!snowflake(channelId)) throw new SystemSettingsError("Invalid channel ID.");
  let channel;
  try { channel = await guild.channels.fetch(channelId, { force: true }); }
  catch { throw new SystemSettingsError("Channel is unavailable in this server."); }
  const allowedTypes = key === "feed" && !allowFeedAnnouncement ? [0] : [0, 5];
  if (!channel || String(channel.guildId) !== String(guild.id) || !allowedTypes.includes(channel.type)) {
    throw new SystemSettingsError("Choose a supported text channel in this server.");
  }
  const permissions = guild.members?.me && channel.permissionsFor?.(guild.members.me);
  if (!permissions?.has(["ViewChannel", "SendMessages", "EmbedLinks"])) {
    throw new SystemSettingsError("Meowz needs View Channel, Send Messages and Embed Links in that channel.");
  }
  return channel;
}

async function recordSystemChange(guildId, kind, source) {
  try {
    await addPanelEvent(guildId, { kind, level: 2, message: "System settings changed via " + (source === "website" ? "website" : "Discord") + "." });
    return true;
  } catch { return false; }
}

// The same writes are used by slash commands, the setup wizard and the web
// dashboard. No caller supplies a table name. Feed writes invalidate its cache.
async function setSystemDestination(guild, key, channelId, { source = "discord", audit = true, allowFeedAnnouncement = false } = {}) {
  const spec = destinationSpec(key);
  if (!guild?.id) throw new SystemSettingsError("Server only.");
  if (channelId !== null) await validateChannel(guild, key, channelId, { allowFeedAnnouncement });
  if (key === "feed") {
    if (channelId === null) await resetFeedChannel(guild.id);
    else await setFeedChannel(guild.id, channelId);
  } else if (channelId === null) {
    await pool.query(`DELETE FROM ${spec.table} WHERE guild_id=$1`, [guild.id]);
  } else {
    await pool.query(`INSERT INTO ${spec.table} (guild_id, channel_id) VALUES ($1,$2)
      ON CONFLICT (guild_id) DO UPDATE SET channel_id=EXCLUDED.channel_id, enabled=TRUE, updated_at=NOW()`, [guild.id, channelId]);
  }
  return { auditRecorded: audit ? await recordSystemChange(guild.id, spec.event, source) : null };
}

async function changeFeedLevel(guildId, level, { source = "discord" } = {}) {
  if (![1, 2, 3].includes(level)) throw new SystemSettingsError("Feed level must be 1, 2 or 3.");
  if (!await setFeedLevel(guildId, level)) throw new SystemSettingsError("Configure a feed channel first.", 409);
  return { auditRecorded: await recordSystemChange(guildId, "feed_level_changed", source) };
}

module.exports = { destinationSpec, setSystemDestination, changeFeedLevel, recordSystemChange, SystemSettingsError, snowflake };
