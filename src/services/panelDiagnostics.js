const { pool } = require("../db/pool");

// A single source of truth for the non-owner system destinations displayed
// in both the Discord panel and the manager-only website dashboard.
const SYSTEM_DESTINATIONS = [
  { key: "deploy", label: "Deploy notifications", table: "deploy_channel_settings" },
  { key: "roblox", label: "Roblox alerts", table: "roblox_alert_settings" },
  { key: "errors", label: "Error alerts", table: "error_alert_settings" },
  { key: "feed", label: "Bot feed", table: "feed_channel_settings" },
];

const REQUIRED_PERMISSIONS = [
  ["ViewChannel", "View Channels"],
  ["SendMessages", "Send Messages"],
  ["EmbedLinks", "Embed Links"],
  ["AttachFiles", "Attach Files"],
  ["ManageChannels", "Manage Channels"],
];

async function readSystemDestinations(guildId) {
  return Promise.all(SYSTEM_DESTINATIONS.map(async ({ key, label, table }) => {
    try {
      // Table and column names come exclusively from the constants above.
      const fields = key === "feed" ? "channel_id, enabled, level" : "channel_id, enabled";
      const { rows } = await pool.query(`SELECT ${fields} FROM ${table} WHERE guild_id=$1`, [guildId]);
      const row = rows?.[0];
      const channelId = row?.channel_id ? String(row.channel_id) : null;
      const state = !channelId ? "not_configured" : row.enabled === true ? "enabled" :
        row.enabled === false ? "disabled" : "unavailable";
      const level = Number(row?.level);
      return { key, label, state, channelId, ...(key === "feed" && channelId ? {
        level: Number.isInteger(level) && level >= 1 && level <= 3 ? level : 2,
      } : {}) };
    } catch {
      return { key, label, state: "unavailable", channelId: null };
    }
  }));
}

function readBotPermissions(guild) {
  return REQUIRED_PERMISSIONS.map(([key, label]) => {
    try {
      const granted = guild?.members?.me?.permissions?.has(key);
      return { key, label, granted: typeof granted === "boolean" ? granted : null };
    } catch {
      return { key, label, granted: null };
    }
  });
}

async function readPanelDiagnostics(client, guildId, guild = client?.guilds?.cache?.get(guildId)) {
  return {
    guildId: String(guildId),
    permissions: readBotPermissions(guild),
    destinations: await readSystemDestinations(guildId),
    commandCount: Number.isInteger(client?.commands?.size) ? client.commands.size : null,
    checkedAt: new Date().toISOString(),
  };
}

module.exports = { SYSTEM_DESTINATIONS, readSystemDestinations, readPanelDiagnostics };
