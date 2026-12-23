const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function load(file, dependencies) {
  const filename = path.resolve(__dirname, "../" + file);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    module, require: name => {
      assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
      return dependencies[name];
    },
  }, { filename });
  return module.exports;
}
const plain = value => JSON.parse(JSON.stringify(value));
(async () => {
  const guildId = "123456789012345678";
  const queries = [];
  const pool = { query: async (sql, args) => {
    queries.push([sql, args]);
    assert.deepEqual(plain(args), [guildId]);
    if (sql.includes("deploy_channel_settings")) return { rows: [{ channel_id: "111111111111111111", enabled: true }] };
    if (sql.includes("roblox_alert_settings")) return { rows: [] };
    if (sql.includes("error_alert_settings")) throw new Error("never expose this internal error");
    if (sql.includes("feed_channel_settings")) return { rows: [{ channel_id: "222222222222222222", enabled: false, level: 3 }] };
    throw new Error("Unexpected table");
  } };
  const diagnostics = load("src/services/panelDiagnostics.js", { "../db/pool": { pool } });
  const guild = { id: guildId, members: { me: { permissions: { has: key => {
    if (key === "AttachFiles") throw new Error("unknown");
    return key !== "ManageChannels";
  } } } } };
  const client = { commands: new Map([["help", {}]]), guilds: { cache: new Map([[guildId, guild]]) } };
  const result = plain(await diagnostics.readPanelDiagnostics(client, guildId));
  assert.equal(result.guildId, guildId);
  assert.equal(result.commandCount, 1);
  assert.deepEqual(result.destinations.map(row => [row.key, row.state, row.channelId, row.level ?? null]), [
    ["deploy", "enabled", "111111111111111111", null],
    ["roblox", "not_configured", null, null],
    ["errors", "unavailable", null, null],
    ["feed", "disabled", "222222222222222222", 3],
  ]);
  assert.deepEqual(result.permissions.map(row => row.granted), [true, true, true, null, false]);
  assert.equal(queries.length, 4);
  assert.ok(queries.every(([sql]) => !sql.includes("backup") && /^SELECT/.test(sql)));
  assert.doesNotMatch(JSON.stringify(result), /secret|internal error|backup/i);
  const noMember = plain(await diagnostics.readPanelDiagnostics({}, guildId, {}));
  assert.ok(noMember.permissions.every(row => row.granted === null));
  assert.equal(noMember.commandCount, null);
  // The actual Discord diagnostics and channels views must consume the
  // shared service rather than reconstructing independent data.
  const embed = () => ({
    fields: [], setFooter() { return this; }, setDescription() { return this; },
    addFields(...fields) { this.fields.push(...fields.flat()); return this; },
  });
  const pages = load("src/utils/panelPages.js", {
    "./embeds": { baseEmbed: embed },
    "./panelAccess": { PAGE_INFO: { diag: {}, channels: {} }, visiblePages: () => ["diag", "channels"] },
    os: {}, perf_hooks: {}, "../db/pool": { pool },
    "../services/maintenance": {}, "../services/panelEvents": {},
    "../services/backupPolicy": {}, "../services/panelDiagnostics": diagnostics, "../services/panelActivity": {},
  });
  const discord = await pages.buildPanelEmbed(client, guildId, "diag");
  const permissions = discord.fields.find(field => field.name === "Bot permissions").value;
  assert.match(permissions, /Missing: Manage Channels/);
  assert.match(permissions, /unavailable/);
  const destinations = discord.fields.find(field => field.name === "Saved destinations").value;
  assert.match(destinations, /Deploy notifications: <#111111111111111111> · Enabled/);
  assert.match(destinations, /Roblox alerts: Not configured/);
  assert.match(destinations, /Error alerts: Unavailable/);
  assert.match(destinations, /Bot feed: <#222222222222222222> · Disabled · Level 3/);
  assert.doesNotMatch(destinations, /backup/i);
  const channels = await pages.buildPanelEmbed(client, guildId, "channels");
  assert.equal(channels.fields.length, 4);
  assert.equal(channels.fields[0].value, "<#111111111111111111> · Enabled");
  const requireToken = () => {};
  let resolved = guild, handler;
  const routes = load("src/web/panelDiagnosticsRoutes.js", {
    "./apiAuth": { requireToken },
    "./guildContext": { resolveGuild: (_, res) => resolved || (res.status(404).json({ ok: false }), null) },
    "../services/panelDiagnostics": diagnostics,
  });
  routes.registerRoutes({ get(route, auth, fn) {
    assert.equal(route, "/api/guilds/:guildId/panel-diagnostics");
    assert.equal(auth, requireToken);
    handler = fn;
  } });
  let status = 200, body;
  const res = { status(code) { status = code; return this; }, json(value) { body = plain(value); return this; } };
  await handler({ app: { locals: { meowzClient: client } }, params: { guildId } }, res);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.guildId, guildId);
  assert.deepEqual(body.destinations, result.destinations);
  const before = queries.length;
  resolved = null;
  await handler({ app: { locals: { meowzClient: client } }, params: { guildId: "foreign" } }, res);
  assert.equal(status, 404);
  assert.equal(queries.length, before, "Unresolved guild must not query diagnostics.");
  console.log("Shared panel diagnostics regression tests passed");
})().catch(err => { console.error(err); process.exitCode = 1; });
