const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const plain = x => JSON.parse(JSON.stringify(x));
function load(file, dependencies) {
  const filename = path.resolve(__dirname, "../" + file);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    module, process: { env: { OWNER_ID: "999999999999999999" } }, Date, Number,
    require: name => {
      assert.ok(Object.hasOwn(dependencies, name), "Unexpected dependency " + name);
      return dependencies[name];
    },
  }, { filename });
  return module.exports;
}
(async () => {
  const id = "123456789012345678", actor = "222222222222222222", ch = "333333333333333333", ch2 = "444444444444444444";
  let allowPermission = true, memberManage = true, memberFetchFails = false, channelGuild = id, channelType = 0, botPerm = true, auditFails = false;
  const queries = [], events = [], settings = new Map(), commandChecks = [];
  const pool = { query: async (sql, args = []) => {
    queries.push([sql, plain(args)]);
    if (/CREATE TABLE|CREATE INDEX|ALTER TABLE|WHERE level IS NULL/.test(sql)) return { rows: [] };
    const table = sql.match(/(?:FROM|INTO|UPDATE) (\w+_settings)/)?.[1];
    if (!table) throw new Error("Unexpected query " + sql);
    assert.equal(args[0], id);
    if (/^SELECT/.test(sql)) return { rows: settings.has(table) ? [settings.get(table)] : [] };
    if (/^INSERT/.test(sql)) { const old = settings.get(table); settings.set(table, { channel_id: args[1], enabled: true, level: old?.level || 2 }); return {rowCount:1}; }
    if (/^DELETE/.test(sql)) { settings.delete(table); return {rowCount:1}; }
    if (/^UPDATE/.test(sql)) { const row = settings.get(table); if (!row) return {rowCount:0}; row.level = args[1]; return {rowCount:1}; }
    throw new Error("Unknown SQL " + sql);
  } };
  const diagnostics = load("src/services/panelDiagnostics.js", { "../db/pool": { pool } });
  const feed = load("src/services/feed.js", { "../db/pool": { pool } });
  const service = load("src/services/systemChannelSettings.js", { "../db/pool": { pool }, "./feed": feed, "./panelDiagnostics": diagnostics,
    "./panelEvents": { addPanelEvent: async (guildId, event) => { if (auditFails) throw new Error("secret error"); assert.equal(guildId,id); events.push(plain(event)); } } });
  const guild = { id, members: { me: {}, fetch: async options => {
    if (memberFetchFails) throw new Error("private membership error");
    assert.equal(options.user, actor); assert.equal(options.force,true);
    return { permissions: { has: () => memberManage }, roles: { cache: new Map([["role", {}]]) } };
  } }, channels: { fetch: async (channelId, options) => {
    assert.ok([ch,ch2].includes(channelId)); assert.equal(options.force,true);
    return { id: channelId, guildId: channelGuild, type: channelType, permissionsFor: () => ({ has: flags => botPerm && flags.includes("EmbedLinks") }) };
  } } };
  assert.equal((await service.setSystemDestination(guild,"deploy",ch)).auditRecorded,true);
  assert.equal(settings.get("deploy_channel_settings").channel_id,ch);
  assert.equal(events.at(-1).kind,"deploy_channel_changed");
  await service.setSystemDestination(guild,"feed",ch);
  assert.equal((await feed.getFeedSetting(id)).channel_id,ch);
  await service.changeFeedLevel(id,3);
  assert.equal((await feed.getFeedSetting(id)).level,3);
  await service.setSystemDestination(guild,"feed",ch2);
  assert.equal((await feed.getFeedSetting(id)).channel_id,ch2);
  assert.equal((await feed.getFeedSetting(id)).level,3); // channel change preserves verbosity
  await service.setSystemDestination(guild,"feed",null);
  assert.equal(await feed.getFeedSetting(id),null);
  await assert.rejects(() => service.changeFeedLevel(id,2), /Configure a feed channel/);
  const count = events.length;
  await assert.rejects(() => service.setSystemDestination(guild,"backups",ch),/Unknown/);
  botPerm=false;
  await assert.rejects(() => service.setSystemDestination(guild,"deploy",ch2), /needs View Channel/);
  botPerm=true; channelGuild="555555555555555555";
  await assert.rejects(() => service.setSystemDestination(guild,"deploy",ch2), /in this server/);
  channelGuild=id; channelType=5;
  await assert.rejects(() => service.setSystemDestination(guild,"feed",ch), /supported text channel/);
  channelType=0;
  assert.equal(events.length,count);
  assert.equal(settings.get("deploy_channel_settings").channel_id,ch);

  let handler;
  const token = () => {};
  const routes = load("src/web/systemChannelRoutes.js", {
    "./apiAuth": { requireToken: token }, "./guildContext": { resolveGuild: (req,res) => req.guild || (res.status(404).json({ok:false}),null) },
    "../services/panelDiagnostics": diagnostics, "../services/systemChannelSettings": service,
    "../services/commandPerms": { canRunCommand: async (interaction,command) => { commandChecks.push([interaction.user.id,command,interaction.member?.roles?.cache.has("role")]); return allowPermission; } },
  });
  routes.registerRoutes({ put: (route, auth, fn) => { assert.equal(route,"/api/guilds/:guildId/system-destinations/:key"); assert.equal(auth,token); handler=fn; } });
  async function call(key, body, selectedGuild=guild) {
    let status=200, result, cache;
    const res={set(k,v){if(k==="Cache-Control")cache=v;},status(n){status=n;return this;},json(v){result=plain(v);}};
    await handler({params:{key},body,guild:selectedGuild},res);
    assert.equal(cache,"no-store");return {status,result};
  }
  let r = await call("deploy", {actorId:actor,channelId:ch2});
  assert.equal(r.status,200);assert.equal(r.result.destination.channelId,ch2);
  assert.deepEqual(commandChecks.at(-1),[actor,"set_deploy_channel",true]);
  assert.match(events.at(-1).message,/website/);
  allowPermission=false;
  r=await call("deploy",{actorId:actor,channelId:null}); assert.equal(r.status,403);
  assert.equal(settings.get("deploy_channel_settings").channel_id,ch2);
  allowPermission=true;memberManage=false;
  r=await call("deploy",{actorId:actor,channelId:null});assert.equal(r.status,403);
  memberManage=true;memberFetchFails=true;
  r=await call("deploy",{actorId:actor,channelId:null});assert.equal(r.status,403);
  memberFetchFails=false;
  r=await call("deploy",{actorId:"invalid",channelId:null});assert.equal(r.status,403);
  r=await call("deploy",{actorId:actor,channelId:ch,demo:true});assert.equal(r.status,400);
  r=await call("backups",{actorId:actor,channelId:ch});assert.equal(r.status,400);
  r=await call("feed-level",{actorId:actor,level:"2"});assert.equal(r.status,400);
  r=await call("feed-level",{actorId:actor,level:2});assert.equal(r.status,409);
  r=await call("deploy",{actorId:actor,channelId:null});assert.equal(r.status,200);
  assert.equal(r.result.destination.state,"not_configured");assert.deepEqual(commandChecks.at(-1),[actor,"reset_deploy_channel",true]);
  r=await call("feed",{actorId:actor,channelId:ch});assert.equal(r.status,200);
  r=await call("feed-level",{actorId:actor,level:1});assert.equal(r.status,200);assert.equal(r.result.destination.level,1);
  auditFails=true;
  r=await call("errors",{actorId:actor,channelId:ch});assert.equal(r.status,200);assert.equal(r.result.auditRecorded,false);
  assert.equal(settings.get("error_alert_settings").channel_id,ch);
  assert.doesNotMatch(JSON.stringify(r.result),/secret|actorId/);
  console.log("Shared system channel settings, cache and permission tests passed");
})().catch(err=>{console.error(err);process.exitCode=1;});
