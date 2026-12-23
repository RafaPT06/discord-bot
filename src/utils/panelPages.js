const { baseEmbed } = require("./embeds");
const { PAGE_INFO, visiblePages } = require("./panelAccess");
const os = require("os");
const { performance } = require("perf_hooks");
const { pool } = require("../db/pool");
const { getMaintenanceEnabled } = require("../services/maintenance");
const { listPanelEvents } = require("../services/panelEvents");
const { isTrustedBackupTarget } = require("../services/backupPolicy");

const PAGES = Object.keys(PAGE_INFO);

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function formatBytes(bytes) {
  const mb = Number(bytes || 0) / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function fmtTs(value, fallback = "never") {
  if (!value) return fallback;
  const t = Math.floor(new Date(value).getTime() / 1000);
  if (!Number.isFinite(t)) return fallback;
  return `<t:${t}:F> (<t:${t}:R>)`;
}

async function dbLatencyMs() {
  const t0 = performance.now();
  await pool.query("SELECT 1");
  return Math.round(performance.now() - t0);
}

async function eventLoopLagMs() {
  const start = performance.now();
  await new Promise((resolve) => setImmediate(resolve));
  return Math.max(0, Math.round(performance.now() - start));
}

async function getChannelSetting(table, guildId) {
  const { rows } = await pool.query(`SELECT channel_id, enabled FROM ${table} WHERE guild_id=$1`, [guildId]);
  return rows?.[0] || null;
}

async function getBackupSetting(guildId) {
  const { rows } = await pool.query("SELECT channel_id, enabled, last_sent_at, created_at, updated_at FROM backup_channel_settings WHERE guild_id=$1", [guildId]);
  return rows?.[0] || null;
}

async function getFeedSetting(guildId) {
  const { rows } = await pool.query("SELECT channel_id, enabled, level FROM feed_channel_settings WHERE guild_id=$1", [guildId]);
  return rows?.[0] || null;
}

async function getPermCount(guildId) {
  const { rows } = await pool.query("SELECT COUNT(*)::int AS n FROM command_permissions WHERE guild_id=$1", [guildId]);
  return rows?.[0]?.n ?? 0;
}

function base(pageLabel) {
  return baseEmbed("Meowz · " + pageLabel)
    .setFooter({ text: "Private control panel · Saved settings" });
}

function settingText(row) {
  if (row === undefined) return "Unavailable";
  if (!row?.channel_id) return "Not configured";
  return `<#${row.channel_id}> · ${row.enabled ? "Enabled" : "Disabled"}`;
}

async function channelFields(guildId, owner) {
  const sources = [
    ["Deploy notifications", () => getChannelSetting("deploy_channel_settings", guildId)],
    ["Roblox alerts", () => getChannelSetting("roblox_alert_settings", guildId)],
    ["Error alerts", () => getChannelSetting("error_alert_settings", guildId)],
    ["Bot feed", () => getFeedSetting(guildId)],
  ];
  if (owner) sources.push(["Full backups", () => getBackupSetting(guildId)]);
  return Promise.all(sources.map(async ([name, read]) => {
    const row = await read().catch(() => undefined);
    const value = settingText(row);
    return { name, value: name === "Full backups" && row?.enabled && !isTrustedBackupTarget(guildId, row.channel_id)
      ? `<#${row.channel_id}> · Blocked`
      : name === "Bot feed" && row?.channel_id ? value + ` · Level ${row.level || 2}` : value };
  }));
}

function eventLine(row) {
  // Historical error messages can include internal diagnostics. Keep the
  // timestamp and event type, not arbitrary backend exception text.
  const kind = String(row.kind || "event").slice(0, 40);
  const message = kind === "error" ? "An action failed. Check the bot service logs for details." :
    String(row.message || "").replace(/\s+/g, " ").slice(0, 160);
  return `**${kind}** · ${message || "Event recorded"}
${fmtTs(row.created_at, "Unknown time")}`;
}

async function buildChannelsPage(guildId, owner) {
  const fields = await channelFields(guildId, owner);
  return base("Channels")
    .setDescription("Saved destinations for system notifications. Use the dashboard or channel setup to make changes.")
    .addFields(fields);
}

async function buildSystemPage(client, guildId) {
  const e = base("System");
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();
  const load = os.loadavg().map((n) => n.toFixed(2)).join(" / ");
  const dbLatency = await dbLatencyMs().then((n) => `${n}ms`).catch(() => "n/a");
  const loopLag = await eventLoopLagMs().then((n) => `${n}ms`).catch(() => "n/a");
  const maintenance = await getMaintenanceEnabled().catch(() => null);

  e.addFields(
    { name: "Uptime", value: formatUptime(process.uptime()), inline: true },
    { name: "Ping", value: `${client.ws.ping}ms`, inline: true },
    { name: "DB Latency", value: dbLatency, inline: true },
    { name: "RSS", value: formatBytes(mem.rss), inline: true },
    { name: "Heap Used", value: formatBytes(mem.heapUsed), inline: true },
    { name: "Heap Total", value: formatBytes(mem.heapTotal), inline: true },
    { name: "External", value: formatBytes(mem.external), inline: true },
    { name: "Array Buffers", value: formatBytes(mem.arrayBuffers), inline: true },
    { name: "Event Loop Lag", value: loopLag, inline: true },
    { name: "CPU User", value: `${Math.round(cpu.user / 1000)}ms`, inline: true },
    { name: "CPU System", value: `${Math.round(cpu.system / 1000)}ms`, inline: true },
    { name: "Load Avg", value: load, inline: true },
    { name: "Node", value: process.version, inline: true },
    { name: "Platform", value: `${os.platform()} ${os.arch()}`, inline: true },
    { name: "Maintenance", value: maintenance === null ? "Unavailable" : maintenance ? "Enabled" : "Disabled", inline: true },
  );

  return e;
}

async function buildDiagnosticsPage(client, guildId, owner) {
  const e = base("Diagnostics");
  const missing = owner ? ["BOT_TOKEN", "OWNER_ID", "DATABASE_URL"].filter(k => !process.env[k]) : [];

  let permsText = "n/a";
  try {
    const g = client.guilds.cache.get(guildId);
    const me = g?.members?.me;
    if (me) {
      const perms = me.permissions;
      const need = [
        ["View Channels", "ViewChannel"],
        ["Send Messages", "SendMessages"],
        ["Embed Links", "EmbedLinks"],
        ["Attach Files", "AttachFiles"],
        ["Manage Channels", "ManageChannels"],
      ];
      const missingPerms = need.filter(([_, f]) => !perms.has(f)).map(([n]) => n);
      permsText = missingPerms.length ? `Missing: ${missingPerms.join(", ")}` : "OK";
    }
  } catch {}

  const checks = await channelFields(guildId, owner);
  e.setDescription("Check the bot's server-level permissions and saved channel settings. This does not verify delivery or channel-specific overrides.");
  e.addFields(
    { name: "Commands loaded", value: String(client.commands?.size || 0), inline: true },
    { name: "Bot permissions", value: permsText, inline: false },
    { name: "Saved destinations", value: checks.map(item => `${item.name}: ${item.value}`).join("\n"), inline: false },
  );
  if (owner) e.addFields({ name: "Required environment", value: missing.length ? `Missing: ${missing.join(", ")}` : "Configured", inline: false });

  return e;
}

async function buildUsagePage(guildId) {
  const e = base("Usage");

  const [topCommands, topUsers, slowCommands, recentErrors] = await Promise.all([
    pool.query(`SELECT command_name, COUNT(*)::int AS uses, SUM(CASE WHEN ok THEN 0 ELSE 1 END)::int AS failures
                FROM command_usage WHERE guild_id=$1 GROUP BY command_name ORDER BY uses DESC, command_name ASC LIMIT 10`, [guildId]).then((r) => r.rows).catch(() => null),
    pool.query(`SELECT user_id, COUNT(*)::int AS uses
                FROM command_usage WHERE guild_id=$1 AND user_id IS NOT NULL GROUP BY user_id ORDER BY uses DESC LIMIT 10`, [guildId]).then((r) => r.rows).catch(() => null),
    pool.query(`SELECT command_name, ROUND(AVG(duration_ms))::int AS avg_ms, MAX(duration_ms)::int AS max_ms, COUNT(*)::int AS samples
                FROM command_usage WHERE guild_id=$1 AND duration_ms IS NOT NULL GROUP BY command_name ORDER BY avg_ms DESC NULLS LAST LIMIT 8`, [guildId]).then((r) => r.rows).catch(() => null),
    pool.query(`SELECT command_name, created_at FROM command_usage WHERE guild_id=$1 AND ok=FALSE ORDER BY created_at DESC LIMIT 5`, [guildId]).then((r) => r.rows).catch(() => null),
  ]);

  const fmtTopCommands = topCommands?.length
    ? topCommands.map((r, i) => `${i + 1}. /${r.command_name} — ${r.uses} use${r.uses === 1 ? "" : "s"}${r.failures ? `, ${r.failures} failed` : ""}`).join("\n")
    : topCommands === null ? "Unavailable" : "No command usage logged yet.";

  const fmtTopUsers = topUsers?.length
    ? topUsers.map((r, i) => `${i + 1}. <@${r.user_id}> — ${r.uses}`).join("\n")
    : topUsers === null ? "Unavailable" : "No users logged yet.";

  const fmtSlow = slowCommands?.length
    ? slowCommands.map((r) => `/${r.command_name} — avg ${r.avg_ms || 0}ms, max ${r.max_ms || 0}ms (${r.samples})`).join("\n")
    : slowCommands === null ? "Unavailable" : "No duration samples yet.";

  const fmtErrors = recentErrors?.length
    ? recentErrors.map((r) => `/${r.command_name} failed\n${fmtTs(r.created_at)}`).join("\n\n")
    : recentErrors === null ? "Unavailable" : "No recent command errors.";

  e.addFields(
    { name: "Top Commands", value: fmtTopCommands.slice(0, 1024), inline: false },
    { name: "Top Users", value: fmtTopUsers.slice(0, 1024), inline: false },
    { name: "Slowest Commands", value: fmtSlow.slice(0, 1024), inline: false },
    { name: "Recent Errors", value: fmtErrors.slice(0, 1024), inline: false },
  );
  return e;
}

async function buildBackupsPage(guildId) {
  const e = base("Backups");
  const setting = await getBackupSetting(guildId).catch(() => undefined);

  const approved = Boolean(setting?.channel_id && isTrustedBackupTarget(guildId, setting.channel_id));
  const scheduled = approved && Boolean(setting?.enabled);

  let nextBackup = "not scheduled";
  if (scheduled && setting?.last_sent_at) {
    const next = new Date(new Date(setting.last_sent_at).getTime() + 7 * 24 * 60 * 60 * 1000);
    nextBackup = fmtTs(next);
  } else if (scheduled) {
    nextBackup = "not sent yet; scheduler will check again";
  }

  e.addFields(
    { name: "Channel", value: setting === undefined ? "Unavailable" : setting?.channel_id ? `<#${setting.channel_id}>` : "Not configured", inline: true },
    { name: "Enabled", value: setting === undefined ? "Unavailable" : scheduled ? "Enabled" : setting?.enabled ? "Blocked" : "Disabled", inline: true },
    { name: "Interval", value: "7 days", inline: true },
    { name: "Last Backup", value: fmtTs(setting?.last_sent_at), inline: false },
    { name: "Next Backup", value: nextBackup, inline: false },
    { name: "Actions", value: "Full database backups are restricted to the bot owner and the approved private destination.", inline: false },
  );
  return e;
}

async function buildPanelEmbed(client, guildId, page, { owner = false } = {}) {
  const p = (page || "overview").toLowerCase();
  const pages = visiblePages(owner);
  const idx = Math.max(0, pages.indexOf(p));
  const pageName = pages[idx] || "overview";

  if (pageName === "channels") return buildChannelsPage(guildId, owner);
  if (pageName === "system") return buildSystemPage(client, guildId);
  if (pageName === "diag") return buildDiagnosticsPage(client, guildId, owner);
  if (pageName === "usage") return buildUsagePage(guildId);
  if (pageName === "backups") return buildBackupsPage(guildId);

  if (pageName === "feed") {
    const feed = await getFeedSetting(guildId).catch(() => undefined);
    const e = base("Feed");
    e.setDescription([
      `**Destination**
${settingText(feed)}`,
      `**Event level**
${feed?.channel_id ? feed.level || 2 : "Not configured"}`,
      "",
      "1 — Critical only\n2 — Critical and system\n3 — All activity",
      "",
      "Configure the feed with `/set_feed_channel` and `/feed_level`. Test delivery from this page when available.",
    ].join("\n"));
    return e;
  }

  if (pageName === "perms") {
    const n = await getPermCount(guildId).catch(() => null);
    const e = base("Permissions");
    e.setDescription([
      `Overrides configured: **${n === null ? "n/a" : n}**`,
      "",
      "Commands:",
      "• `/permissions_check`",
      "• `/perm_list`",
      "• `/perm_show`",
      "• `/perm_set`",
      "• `/perm_add_role`",
      "• `/perm_clear`",
    ].join("\n"));
    return e;
  }

  if (pageName === "logs") {
    const e = base("Logs");
    const rows = await listPanelEvents(guildId, 12).catch(() => null);
    if (!rows?.length) {
      e.setDescription(rows === null ? "Panel logs are unavailable." : "No events logged yet.");
      return e;
    }
    e.setDescription(rows.map(eventLine).join("\n\n").slice(0, 4096));
    e.setFooter({ text: `Private panel · ${rows.length} recent events` });
    return e;
  }

  if (pageName === "sim") {
    const e = base("Simulation");
    e.setDescription([
      "Owner-only test tools:",
      "• `/simulate_deploy`",
      "• `/simulate_error`",
      "• `/simulate_backup`",
      "• `/simulate_roblox`",
      "• `/simulate_feed`",
    ].join("\n"));
    return e;
  }

  const [maintenance, fields, events] = await Promise.all([
    getMaintenanceEnabled().catch(() => null),
    channelFields(guildId, owner),
    listPanelEvents(guildId, 3).catch(() => null),
  ]);
  const guild = client.guilds.cache.get(guildId);
  const configured = fields.filter(item => item.value.includes(" · Enabled")).length;
  const unavailable = fields.some(item => item.value === "Unavailable");
  const e = base("Overview");
  e.setDescription("Manage this server's bot settings and review recent activity.");
  e.addFields(
    { name: "Server", value: String(guild?.name || "Current server").slice(0, 100), inline: true },
    { name: "Bot latency", value: `${client.ws.ping} ms`, inline: true },
    { name: "Maintenance", value: maintenance === null ? "Unavailable" : maintenance ? "Enabled" : "Disabled", inline: true },
    { name: "Enabled destinations", value: unavailable ? `${configured} confirmed · Some settings unavailable` : `${configured} of ${fields.length}`, inline: false },
    { name: "Recent events", value: events === null ? "Unavailable" : events.length ? events.map(eventLine).join("\n\n").slice(0, 1024) : "No events logged yet.", inline: false },
  );
  return e;
}

module.exports = { buildPanelEmbed, PAGES };
