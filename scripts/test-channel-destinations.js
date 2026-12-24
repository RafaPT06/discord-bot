const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const delivery = require('../src/services/channelDelivery');
const security = require('../src/web/apiResponseSecurity');

const guildId = '100000000000000001';
const otherGuild = '200000000000000001';
const textId = '100000000000000010';
const announcementId = '100000000000000011';
const missingId = '100000000000000012';
const foreignId = '100000000000000013';
const forumId = '100000000000000014';
const textOnlyId = '100000000000000015';
const embedId = '100000000000000016';
const missingSendId = '100000000000000017';
const outageId = '100000000000000018';
const noViewId = '100000000000000019';
const nonSendableId = '100000000000000020';
const required = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'AttachFiles'];
const botMember = { id: 'bot' };
let fetches = [], sends = [], failSend = false;
function channel(id, type = 0, permissions = required, guild = guildId) {
  return {
    id, guildId: guild, type, isTextBased: () => true,
    permissionsFor(member) {
      assert.equal(member, botMember);
      return { has: keys => keys.every(key => permissions.includes(key)) };
    },
    async send(payload) {
      if (failSend) throw Error('Discord send failed');
      sends.push({ id, payload });
      return { id: 'sent-message' };
    },
  };
}
const channels = new Map([
  channel(textId), channel(announcementId, 5), channel(foreignId, 0, required, otherGuild),
  channel(forumId, 15), channel(textOnlyId, 0, required.slice(0, 2)),
  channel(embedId, 0, required.slice(0, 3)),
  channel(missingSendId, 0, ['ViewChannel', 'EmbedLinks', 'AttachFiles']),
  channel(noViewId, 0, required.slice(1)),
  { ...channel(nonSendableId), send: undefined },
].map(c => [c.id, c]));
const guild = {
  id: guildId,
  channels: {
    cache: channels,
    async fetch(id, options) {
      fetches.push({ id, options });
      if (id === missingId) throw Object.assign(Error('unknown channel'), { code: 10003 });
      if (id === outageId) throw Error('private upstream error');
      return channels.get(id) || null;
    },
  },
  members: { me: botMember, async fetchMe() { return botMember; } },
};
const rows = new Map();
const writes = [];
const columns = {
  level_settings: ['guild_id', 'channel_id', 'enabled', 'xp_min', 'cooldown_seconds', 'stack_roles'],
  welcome_settings: ['guild_id', 'welcome_channel_id', 'goodbye_channel_id', 'welcome_enabled', 'goodbye_enabled', 'welcome_message', 'goodbye_message', 'welcome_style', 'goodbye_style', 'show_member', 'show_avatar'],
  log_settings: ['guild_id', 'enabled', 'channel_id', 'message_events', 'member_events', 'moderation_events', 'voice_events'],
  moderation_settings: ['guild_id', 'enabled', 'warnings_enabled', 'automod_enabled', 'mod_log_channel_id', 'blocked_words', 'anti_spam', 'link_filter', 'invite_filter'],
  starboard_settings: ['guild_id', 'channel_id', 'threshold', 'emoji'],
};
const pool = {
  async query(sql, values) {
    const query = sql.trim();
    if (query.startsWith('CREATE TABLE')) return { rows: [] };
    const select = query.match(/^SELECT .* FROM (\w+)/);
    if (select) return { rows: rows.has(select[1]) ? [rows.get(select[1])] : [] };
    const insert = query.match(/^INSERT INTO (\w+)/);
    if (insert) {
      const table = insert[1];
      writes.push({ table, values });
      if (!columns[table]) return { rows: [] };
      const row = Object.fromEntries(columns[table].map((key, i) => [key, values[i]]));
      if (table === 'starboard_settings') row.enabled = true;
      rows.set(table, row);
      return { rows: [row] };
    }
    if (query.startsWith('UPDATE starboard_settings')) {
      writes.push({ table: 'starboard_settings', values });
      rows.set('starboard_settings', { ...rows.get('starboard_settings'), enabled: false });
      return { rows: [] };
    }
    throw Error('Unexpected query: ' + query);
  },
};
class EmbedBuilder {
  setColor() { return this; } setTitle() { return this; }
  setDescription() { return this; } setTimestamp() { return this; }
  addFields() { return this; } setImage() { return this; }
}
const modules = {
  '../db/pool': { pool }, './channelDelivery': delivery, '../services/channelDelivery': delivery,
  'discord.js': { EmbedBuilder }, '../utils/brandColors': { BRAND_COLORS: { info: 0, danger: 0 } },
  './apiAuth': { requireToken() {} }, './guildContext': { resolveGuild: req => req.guild },
  './apiResponseSecurity': security,
};
function load(file) {
  const module = { exports: {} };
  const fullPath = path.join(__dirname, '../src', file);
  vm.runInNewContext(fs.readFileSync(fullPath, 'utf8'), {
    module, exports: module.exports, require: name => modules[name] || {}, console,
  }, { filename: fullPath });
  return module.exports;
}
modules['../services/leveling'] = load('services/leveling.js');
modules['../services/welcome'] = load('services/welcome.js');
modules['./serverSettings'] = modules['../services/serverSettings'] = load('services/serverSettings.js');
modules['../services/starboard'] = load('services/starboard.js');
let trackerWrites = 0;
let trackerChannel = missingId;
modules['../db/avatarTrackers'] = {
  async listGuildTrackers() { return [{ userId: '42', channelId: trackerChannel }]; },
  async upsertTracker(_guild, _user, _name, id) { trackerWrites++; trackerChannel = id; },
  async updateTracker(_guild, _user, id) { trackerWrites++; trackerChannel = id; return 1; },
};
modules['../services/robloxApi'] = { async resolveUsername() { return { userId: '42', name: 'TestUser' }; } };
const handlers = new Map();
const app = Object.fromEntries(['get', 'put', 'post', 'patch', 'delete'].map(method => [
  method, (route, auth, handler) => {
    assert.equal(auth, modules['./apiAuth'].requireToken);
    handlers.set(method + ' ' + route, handler);
  },
]));
load('web/coreSettingsRoutes.js').registerRoutes(app);
load('web/starboardDashboardPatch.js').registerRoutes(app);
load('web/avatarTrackerRoutes.js').registerRoutes(app);
async function request(method, route, body) {
  const req = { body, guild, params: { guildId, userId: '42' } };
  const res = {
    code: 200, body: null,
    status(code) { this.code = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  await handlers.get(method + ' /api/guilds/:guildId/' + route)(req, res);
  return res;
}
async function rejectWrite(method, route, body, code = 400) {
  const before = writes.length + trackerWrites;
  const response = await request(method, route, body);
  assert.equal(response.code, code, JSON.stringify(response.body));
  assert.equal(response.body.ok, false);
  assert.equal(writes.length + trackerWrites, before);
  return response.body.error;
}

async function main() {
  assert.equal(delivery.normalizeOptionalChannelId('  '), null);
  assert.equal(delivery.normalizeOptionalChannelId(undefined), undefined);
  assert.throws(() => delivery.normalizeOptionalChannelId([textId]), { statusCode: 400 });
  assert.throws(() => delivery.normalizeOptionalChannelId(123456789012345678), { statusCode: 400 });
  for (const id of [missingId, foreignId, forumId, missingSendId, noViewId, nonSendableId]) {
    await rejectWrite('put', 'leveling', { channelId: id });
  }
  await rejectWrite('put', 'leveling', { channelId: [textId] });
  await rejectWrite('put', 'leveling', []);
  assert.match(await rejectWrite('put', 'leveling', { channelId: embedId }), /Attach Files/);
  const outage = await rejectWrite('put', 'leveling', { channelId: outageId }, 503);
  assert.doesNotMatch(outage, /private upstream/);
  const good = await request('put', 'leveling', { channelId: ' ' + announcementId + ' ' });
  assert.equal(good.body.settings.channelId, announcementId);
  assert.equal(fetches.at(-1).options.force, true);
  assert.equal((await request('put', 'leveling', { channelId: '' })).body.settings.channelId, null);

  // The missing destination is retained on disable, but re-enabling is rejected.
  rows.set('level_settings', { guild_id: guildId, channel_id: missingId, enabled: true });
  const beforeDisable = fetches.length;
  assert.equal((await request('put', 'leveling', { enabled: false })).body.settings.enabled, false);
  assert.equal(fetches.length, beforeDisable);
  await rejectWrite('put', 'leveling', { enabled: true });
  await rejectWrite('put', 'leveling', { enabled: false, channelId: foreignId });
  assert.equal((await request('put', 'leveling', { channelId: null })).body.settings.channelId, null);
  // Reads remain available with invalid historical settings.
  rows.set('level_settings', { channel_id: missingId, enabled: true });
  const beforeRead = fetches.length;
  assert.equal((await request('get', 'leveling')).body.settings.channelId, missingId);
  assert.equal(fetches.length, beforeRead);

  await rejectWrite('put', 'welcome', { welcomeChannelId: textOnlyId });
  const welcome = await request('put', 'welcome', { welcomeChannelId: textOnlyId, welcomeStyle: 'text', goodbyeChannelId: textOnlyId });
  assert.equal(welcome.body.settings.welcomeChannelId, textOnlyId);
  await rejectWrite('put', 'welcome', { welcomeStyle: 'card' });
  await rejectWrite('put', 'welcome', { goodbyeStyle: 'card' });
  await rejectWrite('put', 'welcome', { welcomeChannelId: textId, goodbyeChannelId: foreignId });
  assert.equal((await request('put', 'welcome', { welcomeStyle: 'card', welcomeEnabled: false })).body.settings.welcomeEnabled, false);
  await rejectWrite('put', 'welcome', { welcomeEnabled: true });

  await rejectWrite('put', 'logs', { enabled: true, channelId: textOnlyId });
  assert.equal((await request('put', 'logs', { enabled: true, channelId: embedId })).code, 200);
  await rejectWrite('put', 'moderation', { modLogChannelId: foreignId });
  assert.equal((await request('put', 'moderation', { modLogChannelId: embedId })).code, 200);
  await rejectWrite('put', 'starboard', { enabled: true, channelId: announcementId });
  await rejectWrite('put', 'starboard', { enabled: true, channelId: textOnlyId });
  await rejectWrite('put', 'starboard', { enabled: true, channelId: foreignId });
  assert.equal((await request('put', 'starboard', { enabled: true, channelId: embedId })).code, 200);
  assert.equal((await request('put', 'starboard', { enabled: false })).body.settings.enabled, false);

  await rejectWrite('post', 'avatar-trackers', { channelId: foreignId, user: 'TestUser' });
  await rejectWrite('patch', 'avatar-trackers/:userId', { channelId: announcementId, enabled: true });
  await rejectWrite('patch', 'avatar-trackers/:userId', { channelId: missingId, enabled: true });
  await rejectWrite('post', 'avatar-trackers', { channelId: embedId, user: 'TestUser' });
  assert.equal((await request('patch', 'avatar-trackers/:userId', { channelId: missingId, enabled: false })).code, 200);
  await rejectWrite('patch', 'avatar-trackers/:userId', { channelId: foreignId, enabled: false });
  assert.equal((await request('post', 'avatar-trackers', { channelId: textId, user: 'TestUser' })).code, 200);
  assert.equal((await request('patch', 'avatar-trackers/:userId', { channelId: textId, enabled: true })).code, 200);
  assert.equal(trackerWrites, 3);

  // A pre-existing foreign channel cannot receive messages, even if lookup
  // unexpectedly returns one. No global-client channel lookup is used.
  rows.set('starboard_settings', { enabled: true, channel_id: foreignId, emoji: '⭐', threshold: 1 });
  const reaction = { count: 2, emoji: { name: '⭐' }, message: { guild, guildId, id: 'source', channelId: textId } };
  const client = { channels: { fetch() { assert.fail('Global channel lookup'); } } };
  const beforeSends = sends.length;
  await modules['../services/starboard'].handleStarboardReaction(client, reaction, { bot: false });
  assert.equal(sends.length, beforeSends);
  rows.set('starboard_settings', { enabled: true, channel_id: embedId, emoji: '⭐', threshold: 1 });
  await modules['../services/starboard'].handleStarboardReaction(client, reaction, { bot: false });
  assert.equal(sends.at(-1).id, embedId);

  const events = load('services/dashboardEvents.js');
  rows.set('log_settings', { enabled: true, channel_id: foreignId });
  assert.equal(await events.sendLog(guild, 'message', 'Test'), false);
  rows.set('log_settings', { enabled: true, channel_id: embedId });
  failSend = true;
  assert.equal(await events.sendLog(guild, 'message', 'Test'), false);
  failSend = false;
  assert.equal(await events.sendLog(guild, 'message', 'Test'), true);
  console.log('Channel destination tests passed (validation, save recovery and scoped delivery).');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
