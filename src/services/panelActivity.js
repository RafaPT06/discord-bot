const { pool } = require("../db/pool");
const { OWNER_COMMANDS, STRICT_OWNER_COMMANDS } = require("./commandPerms");
const { listPanelEvents } = require("./panelEvents");

const PUBLIC_EVENT_LABELS = Object.freeze({
  deploy_channel_changed: "Deploy channel changed",
  roblox_channel_changed: "Roblox alert channel changed",
  error_channel_changed: "Error alert channel changed",
  feed_channel_changed: "Feed channel changed",
  feed_level_changed: "Feed level changed",
  setup: "System channels configured",
  setup_wizard: "System channels configured",
  deploy_test: "Deploy test sent",
  feed_test: "Feed test sent",
  logs_clear: "Panel logs cleared",
  error: "Panel action failed",
});

const commandName = value => typeof value === "string" && /^[a-z0-9_-]{1,32}$/.test(value) ? value : null;
const count = value => value !== null && value !== undefined && Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const iso = value => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toISOString() : null;

async function readRows(sql, args, convert) {
  try {
    const { rows } = await pool.query(sql, args);
    if (!Array.isArray(rows)) return null;
    return rows.map(convert).filter(Boolean);
  } catch {
    return null;
  }
}

// All-time aggregates of the retained guild usage table, not a time-window
// estimate. The public view excludes owner/restricted commands before LIMIT;
// actor identities are only queried for the existing private Discord panel.
async function readCommandUsage(guildId, { includePrivate = false, includeUsers = false } = {}) {
  const hidden = [...new Set([...OWNER_COMMANDS, ...STRICT_OWNER_COMMANDS])];
  const where = includePrivate ? "guild_id=$1" : "guild_id=$1 AND NOT (command_name = ANY($2::text[]))";
  const args = includePrivate ? [guildId] : [guildId, hidden];
  const permitted = name => commandName(name) && (includePrivate || !hidden.includes(name));
  const [topCommands, slowCommands, recentErrors, topUsers] = await Promise.all([
    readRows(`SELECT command_name, COUNT(*)::int AS uses, SUM(CASE WHEN ok THEN 0 ELSE 1 END)::int AS failures
      FROM command_usage WHERE ${where} GROUP BY command_name ORDER BY uses DESC, command_name ASC LIMIT 10`, args, row => {
      const command = permitted(row.command_name) ? row.command_name : null;
      const uses = count(row.uses), failures = count(row.failures);
      return command && uses !== null && failures !== null && failures <= uses ? { command, uses, failures } : null;
    }),
    readRows(`SELECT command_name, ROUND(AVG(duration_ms))::int AS avg_ms, MAX(duration_ms)::int AS max_ms, COUNT(*)::int AS samples
      FROM command_usage WHERE ${where} AND duration_ms IS NOT NULL GROUP BY command_name ORDER BY avg_ms DESC NULLS LAST, command_name ASC LIMIT 8`, args, row => {
      const command = permitted(row.command_name) ? row.command_name : null;
      const avgMs = count(row.avg_ms), maxMs = count(row.max_ms), samples = count(row.samples);
      return command && avgMs !== null && maxMs !== null && samples !== null && avgMs <= maxMs ? { command, avgMs, maxMs, samples } : null;
    }),
    readRows(`SELECT command_name, created_at FROM command_usage WHERE ${where} AND ok=FALSE ORDER BY created_at DESC LIMIT 5`, args, row => {
      const command = permitted(row.command_name) ? row.command_name : null;
      const createdAt = iso(row.created_at);
      return command && createdAt ? { command, createdAt } : null;
    }),
    includeUsers ? readRows(`SELECT user_id, COUNT(*)::int AS uses FROM command_usage WHERE ${where}
      AND user_id IS NOT NULL GROUP BY user_id ORDER BY uses DESC, user_id ASC LIMIT 10`, args, row => {
      const uses = count(row.uses);
      return /^\d{15,25}$/.test(String(row.user_id || "")) && uses !== null ? { userId: String(row.user_id), uses } : null;
    }) : Promise.resolve(null),
  ]);
  return { topCommands, slowCommands, recentErrors, ...(includeUsers ? { topUsers } : {}) };
}

async function readPublicPanelEvents(guildId, limit = 12) {
  try {
    const rows = await listPanelEvents(guildId, limit, { publicKinds: Object.keys(PUBLIC_EVENT_LABELS) });
    return rows.map(row => {
      const createdAt = iso(row.created_at);
      return createdAt && Object.hasOwn(PUBLIC_EVENT_LABELS, row.kind)
        ? { kind: row.kind, label: PUBLIC_EVENT_LABELS[row.kind], createdAt } : null;
    }).filter(Boolean).slice(0, limit);
  } catch {
    return null;
  }
}

async function readPanelActivity(guildId) {
  const [usage, events] = await Promise.all([readCommandUsage(guildId), readPublicPanelEvents(guildId)]);
  return { guildId: String(guildId), ...usage, events, checkedAt: new Date().toISOString() };
}

module.exports = { readCommandUsage, readPublicPanelEvents, readPanelActivity };
