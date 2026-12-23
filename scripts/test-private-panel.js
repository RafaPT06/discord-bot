const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { PermissionFlagsBits, PermissionsBitField, MessageFlags, MessageFlagsBitField } = require("discord.js");
const { pool } = require("../src/db/pool");
const panel = require("../src/commands/panel");
const { handlePanelSelect } = require("../src/handlers/panelSelect");
const { handlePanelButton } = require("../src/handlers/panelButtons");
const { getPanelAccess } = require("../src/utils/panelAccess");
const { buildPanelPayload } = require("../src/utils/panelView");
const { buildPanelEmbed } = require("../src/utils/panelPages");
const { sendFeed } = require("../src/services/feed");
const { buildFeedEmbed } = require("../src/utils/feedEmbed");

const ownerBefore = process.env.OWNER_ID;
process.env.OWNER_ID = "owner";
const originalQuery = pool.query;
let maintenance = false, overrides = [], sent = [], queries = [], cleared = 0, backups = 0, maintenanceWrites = 0, feedResult = false;
let destinationGuild = "guild", destinationEnabled = true, sendFailure = false;
const longEvent = "Long event ".repeat(150);
const events = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1, kind: i === 0 ? "error" : "setup", level: 2,
  message: i === 0 ? "internal secret diagnostic" : longEvent, created_at: "2026-12-01T10:00:00Z",
}));

pool.query = async (sql, args = []) => {
  queries.push([sql, args]);
  if (sql.includes("command_permissions")) {
    if (sql.includes("COUNT")) return { rows: [{ n: overrides.length }] };
    return { rows: overrides.filter(row => Array.isArray(args[1]) ? args[1].includes(row.command_name) : row.command_name === args[1]) };
  }
  if (sql.includes("app_state") && /^\s*SELECT/.test(sql)) return { rows: [{ value: String(maintenance) }] };
  if (sql.includes("FROM panel_events")) return { rows: events.slice(0, args[1]) };
  if (sql.includes("FROM command_usage")) return { rows: [] };
  if (sql.includes("backup_channel_settings")) return { rows: [{ channel_id: "backup-channel", enabled: true }] };
  if (sql.includes("deploy_channel_settings")) return { rows: destinationEnabled ? [{ channel_id: "deploy-channel", enabled: true }] : [] };
  if (sql.includes("FROM feed_channel_settings")) return { rows: [{ channel_id: "feed-channel", enabled: true, level: 2 }] };
  return { rows: [] };
};

const client = {
  ws: { ping: 42 }, commands: new Map(),
  guilds: { cache: new Map([["guild", { name: "Meowz test", members: { me: { permissions: new PermissionsBitField(PermissionFlagsBits.ManageChannels) } } }]]) },
  channels: { fetch: async id => ({
    guildId: destinationGuild, isTextBased: () => true,
    send: async payload => { if (sendFailure) throw new Error("send failed"); sent.push([id, payload]); return { id: "sent" }; },
  }) },
  user: { id: "bot" },
};

// Run the real action handler with stubbed mutation services so these tests
// never send a real backup, toggle live maintenance, or delete database rows.
const handlerPath = path.resolve(__dirname, "../src/handlers/panelActionButtons.js");
const handlerRequire = createRequire(handlerPath);
const mod = { exports: {} };
vm.runInThisContext("(function(require,module,exports){" + fs.readFileSync(handlerPath, "utf8") + "\n})", { filename: handlerPath })(
  name => {
    if (name === "../services/panelEvents") return {
      addPanelEvent: async () => {}, clearPanelEvents: async () => { cleared++; },
    };
    if (name === "../services/maintenance") return {
      getMaintenanceEnabled: async () => maintenance,
      setMaintenanceEnabled: async value => { maintenanceWrites++; maintenance = value; },
    };
    if (name === "../services/presenceManager") return { refreshPresenceRotation: async () => {} };
    if (name === "../services/backupScheduler") return { runBackupNow: async () => { backups++; } };
    if (name === "../services/feed") return { sendFeed: async () => feedResult, setFeedChannel: async () => {} };
    return handlerRequire(name);
  }, mod, mod.exports
);
const { handlePanelAction } = mod.exports;

function interaction(userId = "manager", perms = [PermissionFlagsBits.ManageGuild], { id = "", page, privateMessage = true, roles = [] } = {}) {
  const calls = [];
  return {
    guildId: "guild", guild: client.guilds.cache.get("guild"), client, user: { id: userId },
    memberPermissions: new PermissionsBitField(perms),
    member: { roles: { cache: new Map(roles.map(role => [role, {}])) } },
    customId: id, values: page ? [page] : [],
    message: { flags: new MessageFlagsBitField(privateMessage ? MessageFlags.Ephemeral : 0) },
    calls,
    reply: async payload => { calls.push(["reply", payload]); },
    deferReply: async payload => { calls.push(["deferReply", payload]); },
    deferUpdate: async () => { calls.push(["deferUpdate"]); },
    editReply: async payload => { calls.push(["editReply", payload]); },
    followUp: async payload => { calls.push(["followUp", payload]); },
  };
}

function serialized(payload) {
  return JSON.stringify({ ...payload, embeds: payload.embeds?.map(e => e.toJSON()), components: payload.components?.map(r => r.toJSON()) });
}
function edit(i) { return i.calls.filter(call => call[0] === "editReply").at(-1)?.[1]; }
function follow(i) { return i.calls.filter(call => call[0] === "followUp").at(-1)?.[1]; }
function options(payload) { return payload.components[0].toJSON().components[0].options; }
function buttons(payload) { return payload.components.flatMap(row => row.toJSON().components).filter(component => component.type === 2); }
function idFor(payload, label) { return buttons(payload).find(button => button.label === label)?.custom_id; }
async function action(id, userId = "manager", perms = [PermissionFlagsBits.ManageGuild], extra = {}) {
  const i = interaction(userId, perms, { id, ...extra });
  await handlePanelAction(i, client);
  return i;
}

(async () => {
  let i = interaction();
  await panel.execute(i, client);
  assert.deepEqual(i.calls[0], ["deferReply", { ephemeral: true }]);
  assert.match(serialized(edit(i)), /Meowz · Overview/);
  assert(!options(edit(i)).some(o => ["system", "backups", "sim"].includes(o.value)));
  assert.doesNotMatch(serialized(edit(i)), /backup-channel|Memory RSS|internal secret diagnostic/);
  assert.equal(queries.filter(([sql]) => sql.includes("backup_channel_settings")).length, 0);

  let manager = await getPanelAccess(i);
  let page = await buildPanelPayload(i, client, manager, "channels");
  assert(options(page).find(o => o.value === "channels").default);
  assert(idFor(page, "Refresh"));
  assert(idFor(page, "Setup channels"));
  assert(idFor(page, "Test deploy channel"));
  assert(!idFor(page, "Toggle maintenance"));
  assert(!idFor(page, "Clear panel logs"));
  assert.doesNotMatch(serialized(page), /backup-channel/);
  const own = interaction("owner");
  const owner = await getPanelAccess(own);
  assert(owner.pages.includes("system") && owner.pages.includes("backups") && owner.pages.includes("sim"));
  page = await buildPanelPayload(own, client, owner, "system");
  assert(idFor(page, "Toggle maintenance"));
  assert.match(serialized(page), /Meowz · System/);
  page = await buildPanelPayload(own, client, owner, "backups");
  assert(idFor(page, "Send backup"));
  assert.match(serialized(page), /backup-channel/);
  const fallback = await buildPanelEmbed(client, "guild", "system");
  assert.match(fallback.toJSON().title, /Overview/);

  // The legacy public panel and new IDs on a public message cannot read data.
  i = interaction("member", [], { id: "panel_select", page: "logs", privateMessage: false });
  await handlePanelSelect(i, client);
  assert.equal(i.calls[0][0], "reply");
  i = interaction("manager", [PermissionFlagsBits.ManageGuild], { id: "panel_select:manager", page: "logs", privateMessage: false });
  await handlePanelSelect(i, client);
  assert.equal(i.calls[0][0], "reply");
  i = interaction("member", [], { id: "panel:logs" });
  await handlePanelButton(i);
  assert.equal(i.calls[0][0], "reply");
  for (const id of ["panelact:setup_confirm", "panelact:maintenance_toggle", "panelact:logs_clear:logs:manager"]) {
    i = await action(id, "manager", [PermissionFlagsBits.ManageGuild], { privateMessage: false });
    assert.equal(i.calls[0][0], "reply");
  }
  assert.equal(cleared + backups + maintenanceWrites, 0);

  i = interaction("member", [], { id: "panel_select:manager", page: "logs" });
  await handlePanelSelect(i, client);
  assert.equal(i.calls[0][0], "reply");
  i = interaction("member", [], { id: "panel_select:member", page: "logs" });
  await handlePanelSelect(i, client);
  assert.match(edit(i).content, /no longer have permission/);
  i = interaction("manager", [PermissionFlagsBits.ManageGuild], { id: "panel_select:manager", page: "system" });
  await handlePanelSelect(i, client);
  assert.match(edit(i).content, /no longer have permission/);

  i = await action("panelact:refresh:logs:manager");
  assert.match(serialized(edit(i)), /Meowz · Logs/);
  assert(edit(i).embeds[0].toJSON().description.length <= 4096);
  assert.doesNotMatch(serialized(edit(i)), /internal secret diagnostic/);

  // Delegated panel access does not bypass the setup handler's Manage Server check,
  // even when a role override would otherwise allow setup or owner commands.
  overrides = ["panel", "setup_channels", "maintenance", "perm_clear"].map(command_name => ({
    command_name, allowed_role_ids: ["trusted"], allow_manage_guild: false,
  }));
  const delegated = interaction("delegate", [], { roles: ["trusted"] });
  const access = await getPanelAccess(delegated);
  assert(access);
  assert(!access.actions.has("setup_wizard"));
  assert(!access.actions.has("maintenance_toggle"));
  assert(!access.actions.has("logs_clear"));
  i = await action("panelact:setup_wizard:channels:delegate", "delegate", [], { roles: ["trusted"] });
  assert.match(edit(i).content, /no longer have permission/);
  overrides = [];

  // Permission is checked again after a confirmation is displayed.
  i = await action("panelact:logs_clear:logs:manager");
  let confirm = idFor(edit(i), "Confirm");
  assert(confirm);
  assert.equal(cleared, 0);
  overrides = [{ command_name: "perm_clear", allowed_role_ids: [], allow_manage_guild: false }];
  i = await action(confirm);
  assert.equal(cleared, 0);
  assert.match(edit(i).content, /no longer have permission/);
  overrides = [];
  i = await action("panelact:logs_clear:logs:manager");
  confirm = idFor(edit(i), "Confirm");
  const cancel = idFor(edit(i), "Cancel");
  i = await action(cancel);
  assert.equal(cleared, 0);
  assert.match(serialized(edit(i)), /Meowz · Logs/);
  i = await action(confirm);
  assert.equal(cleared, 0);
  assert.match(follow(i).content, /expired/);
  i = await action("panelact:logs_clear:logs:manager");
  confirm = idFor(edit(i), "Confirm");
  await Promise.all([action(confirm), action(confirm)]);
  assert.equal(cleared, 1);

  i = await action("panelact:maintenance_toggle:system:manager");
  assert.match(edit(i).content, /no longer have permission/);
  i = await action("panelact:maintenance_toggle:system:owner", "owner");
  confirm = idFor(edit(i), "Confirm");
  i = await action(confirm, "owner");
  assert.equal(maintenanceWrites, 1);
  assert(maintenance);
  i = await action("panelact:refresh:overview:manager");
  assert.match(edit(i).content, /no longer have permission/);
  maintenance = false;
  i = await action("panelact:backup_now:backups:owner", "owner");
  confirm = idFor(edit(i), "Confirm");
  i = await action(confirm, "owner");
  assert.equal(backups, 1);

  // The deploy test is local and reports failure instead of claiming success.
  sent = [];
  destinationGuild = "other";
  i = await action("panelact:deploy_test:channels:manager");
  assert.equal(sent.length, 0);
  assert.match(serialized(follow(i)), /Action not completed/);
  destinationGuild = "guild";
  i = await action("panelact:deploy_test:channels:manager");
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], "deploy-channel");
  assert.match(serialized(follow(i)), /Action completed/);
  assert.match(serialized(edit(i)), /Meowz · Channels/);
  destinationEnabled = false;
  i = await action("panelact:deploy_test:channels:manager");
  assert.equal(sent.length, 1);
  assert.match(serialized(follow(i)), /Action not completed/);
  destinationEnabled = true;
  i = await action("panelact:feed_test:feed:manager");
  assert.match(serialized(follow(i)), /not sent/);
  feedResult = true;
  i = await action("panelact:feed_test:feed:manager");
  assert.match(serialized(follow(i)), /Feed test sent/);

  // Actual feed sender distinguishes skipped, foreign-guild, rejected and sent.
  destinationGuild = "feed-test-1";
  sent = [];
  assert.equal(await sendFeed(client, "feed-test-1", 3, buildFeedEmbed("Test", "Activity", 3)), false);
  assert.equal(await sendFeed(client, "feed-test-1", 2, buildFeedEmbed("Test", "System", 2)), true);
  assert.equal(sent.length, 1);
  assert.equal(await sendFeed(client, "feed-test-2", 2, buildFeedEmbed("Test", "System", 2)), false);
  destinationGuild = "feed-test-3";
  sendFailure = true;
  assert.equal(await sendFeed(client, "feed-test-3", 2, buildFeedEmbed("Test", "System", 2)), false);
  assert.equal(buildFeedEmbed("Critical", "Test", 1).toJSON().color, 0xff5c7a);
  assert.equal(buildFeedEmbed("System", "Test", 2).toJSON().color, 0xa0a0a0);

  console.log("Private panel: scoped navigation, legacy rejection, permission rechecks, one-shot confirmations, local test delivery and brand colors passed");
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
}).finally(async () => {
  pool.query = originalQuery;
  if (ownerBefore === undefined) delete process.env.OWNER_ID; else process.env.OWNER_ID = ownerBefore;
  await pool.end();
});
