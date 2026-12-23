const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const plain = x => JSON.parse(JSON.stringify(x));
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
(async () => {
  const guildId = "123456789012345678", createdAt = "2026-12-01T10:00:00.000Z";
  const queries = [];
  let unavailable = false;
  const pool = { query: async (sql, args = []) => {
    queries.push([sql, plain(args)]);
    if (sql.includes("CREATE TABLE") || sql.includes("CREATE INDEX")) return { rows: [] };
    assert.equal(args[0], guildId);
    if (sql.includes("panel_events")) return { rows: [
      { kind: "feed_test", created_at: createdAt, message: "private actor 123456" },
      { kind: "deploy_channel_changed", created_at: createdAt, message: "private source" },
      { kind: "backup_now", created_at: createdAt, message: "private backup target" },
      { kind: "error", created_at: createdAt, message: "private stack" },
    ] };
    if (sql.includes("GROUP BY user_id")) return { rows: [{ user_id: "123456789012345679", uses: 7 }] };
    if (sql.includes("GROUP BY command_name") && sql.includes("duration_ms")) {
      if (unavailable) throw new Error("private diagnostic");
      return { rows: [{ command_name: "help", avg_ms: 10, max_ms: 20, samples: 3 }] };
    }
    if (sql.includes("GROUP BY command_name")) return { rows: [
      { command_name: "help", uses: 7, failures: 1 },
      { command_name: "test_backup", uses: 2, failures: 0 },
      { command_name: "edit_image", uses: 3, failures: 0 },
      { command_name: "<img>", uses: 1, failures: 0 },
    ] };
    if (sql.includes("ok=FALSE")) return { rows: [{ command_name: "help", created_at: createdAt, error: "private stack" }] };
    throw new Error("Unexpected query");
  } };
  const perms = { OWNER_COMMANDS: new Set(["test_backup", "maintenance", "edit_image"]), STRICT_OWNER_COMMANDS: new Set(["test_backup"]) };
  const events = load("src/services/panelEvents.js", { "../db/pool": { pool } });
  const activity = load("src/services/panelActivity.js", {
    "../db/pool": { pool }, "./commandPerms": perms, "./panelEvents": events,
  });
  const result = plain(await activity.readPanelActivity(guildId));
  assert.deepEqual(result.topCommands, [{ command: "help", uses: 7, failures: 1 }]);
  assert.deepEqual(result.slowCommands, [{ command: "help", avgMs: 10, maxMs: 20, samples: 3 }]);
  assert.deepEqual(result.recentErrors, [{ command: "help", createdAt }]);
  assert.deepEqual(result.events.map(row => row.kind), ["feed_test", "deploy_channel_changed", "error"]);
  assert.ok(!Object.hasOwn(result, "topUsers"));
  assert.doesNotMatch(JSON.stringify(result), /private|test_backup|edit_image|backup_now|userId|<img>/);
  const usageQueries = queries.filter(([sql]) => sql.includes("FROM command_usage"));
  assert.equal(usageQueries.length, 3);
  assert.ok(usageQueries.every(([sql, args]) => /guild_id=\$1 AND NOT \(command_name = ANY\(\$2::text\[\]\)\)/.test(sql) && args[1].includes("test_backup") && args[1].includes("edit_image")));
  const [eventSql, eventArgs] = queries.find(([sql]) => sql.includes("FROM panel_events"));
  assert.match(eventSql, /^SELECT kind, created_at FROM panel_events WHERE guild_id=\$1 AND kind = ANY/);
  assert.ok(!eventArgs[2].includes("backup_now") && !eventArgs[2].includes("maintenance_toggle"));
  unavailable = true;
  const partial = plain(await activity.readPanelActivity(guildId));
  assert.equal(partial.slowCommands, null);
  assert.equal(partial.topCommands.length, 1);
  const owner = plain(await activity.readCommandUsage(guildId, { includePrivate: true, includeUsers: true }));
  assert.ok(owner.topCommands.some(row => row.command === "test_backup"));
  assert.deepEqual(owner.topUsers, [{ userId: "123456789012345679", uses: 7 }]);
  assert.ok(queries.filter(([sql]) => /GROUP BY user_id/.test(sql)).length === 1);
  const delegate = plain(await activity.readCommandUsage(guildId, { includeUsers: true }));
  assert.equal(delegate.topCommands.length, 1);
  assert.equal(delegate.topUsers.length, 1);

  const embed = () => ({
    fields: [], setFooter() { return this; }, setDescription(value) { this.description = value; return this; },
    addFields(...fields) { this.fields.push(...fields.flat()); return this; },
  });
  const pages = load("src/utils/panelPages.js", {
    "./embeds": { baseEmbed: embed },
    "./panelAccess": { PAGE_INFO: { usage: {}, logs: {} }, visiblePages: () => ["usage", "logs"] },
    os: {}, perf_hooks: {}, "../db/pool": { pool }, "../services/maintenance": {},
    "../services/panelEvents": events, "../services/backupPolicy": {},
    "../services/panelDiagnostics": {}, "../services/panelActivity": activity,
  });
  unavailable = false;
  const usage = await pages.buildPanelEmbed({}, guildId, "usage");
  assert.match(usage.fields[0].value, /\/help — 7 uses, 1 failed/);
  assert.doesNotMatch(JSON.stringify(usage), /test_backup|edit_image|private stack/);
  const logs = await pages.buildPanelEmbed({}, guildId, "logs");
  assert.match(logs.description, /Feed test sent/);
  assert.doesNotMatch(logs.description, /private|backup_now/);
  const requireToken = () => {};
  let resolved = { id: guildId }, handler;
  const routes = load("src/web/panelActivityRoutes.js", {
    "./apiAuth": { requireToken },
    "./guildContext": { resolveGuild: (_, res) => resolved || (res.status(404).json({ ok: false }), null) },
    "../services/panelActivity": activity,
  });
  routes.registerRoutes({ get(route, auth, fn) {
    assert.equal(route, "/api/guilds/:guildId/panel-activity");
    assert.equal(auth, requireToken); handler = fn;
  } });
  let status = 200, body, cache;
  const res = { set(key, val) { if (key === "Cache-Control") cache = val; }, status(code) { status = code; return this; }, json(value) { body = plain(value); return this; } };
  await handler({ params: { guildId } }, res);
  assert.equal(body.guildId, guildId);
  assert.equal(cache, "no-store");
  assert.equal(status, 200);
  assert.doesNotMatch(JSON.stringify(body), /private|test_backup|userId/);
  const before = queries.length;
  resolved = null;
  await handler({ params: { guildId: "other" } }, res);
  assert.equal(status, 404);
  assert.equal(queries.length, before);
  console.log("Shared panel activity privacy and regression tests passed");
})().catch(err => { console.error(err); process.exitCode = 1; });
