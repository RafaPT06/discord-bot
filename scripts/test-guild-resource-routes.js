const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { requireToken } = require('../src/web/apiAuth');

const guildId = '123456789012345678';
const otherGuildId = '223456789012345678';
const normalId = '100000000000000001';
const highId = '100000000000000002';
const equalId = '100000000000000003';
const managedId = '100000000000000004';
const missingId = '100000000000000005';
const tiedId = '100000000000000006';
const ManageRoles = 268435456n;
const ChannelType = { GuildText: 0, GuildVoice: 2, GuildCategory: 4, GuildAnnouncement: 5, GuildStageVoice: 13, GuildForum: 15 };
const role = (id, name, position, managed = false) => ({
  id, name, position, managed, hexColor: '#112233',
  comparePositionTo: other => position - other.position,
});
const roles = new Map([
  role(guildId, '@everyone', 0),
  role(normalId, 'Reward Z', 3),
  role(highId, 'Above me', 12),
  role(equalId, 'Equal', 10),
  role(managedId, 'Integration', 2, true),
  role(tiedId, 'Reward A', 3),
].map(r => [r.id, r]));
const allDelivery = { ViewChannel: true, SendMessages: true, EmbedLinks: true, AttachFiles: true };
const channels = new Map([
  { id: 'voice', name: 'Voice', type: ChannelType.GuildVoice },
  { id: 'stage', name: 'Stage', type: ChannelType.GuildStageVoice },
  { id: 'category', name: 'Category', type: ChannelType.GuildCategory },
  { id: 'free', name: 'Uncategorized', type: ChannelType.GuildText, position: 4, manageable: true },
  { id: 'b', name: 'B', type: ChannelType.GuildAnnouncement, rawPosition: 2, position: 8, parentId: 'a', parent: { name: 'Alpha' }, manageable: true },
  { id: 'a', name: 'A', type: ChannelType.GuildText, rawPosition: 2, parentId: 'a', parent: { name: 'Alpha' } },
  { id: 'forum', name: 'Forum', type: ChannelType.GuildForum, parentId: 'z', parent: { name: 'Zeta' }, manageable: true },
].map(c => [c.id, {
  ...c, guildId, send() {},
  permissionsFor: () => ({ has: key => key !== 'AttachFiles' || c.id !== 'a' }),
} ]));
let freshRoles = roles;
let failRoles = false;
let failChannels = true;
let hasManageRoles = true;
let roleFetches = 0;
const guild = {
  id: guildId,
  name: 'Test guild',
  icon: 'icon',
  memberCount: 15,
  members: { me: { permissions: { has: bit => bit === ManageRoles && hasManageRoles }, roles: { highest: { position: 10 } } } },
  roles: {
    cache: roles,
    async fetch() { roleFetches++; if (failRoles) throw new Error('private Discord error'); return freshRoles; },
  },
  channels: {
    cache: channels,
    async fetch() { if (failChannels) throw new Error('unavailable'); return channels; },
  },
};

const dbCalls = [];
let failDb = false;
let removedCount = 1;
const rewardRows = [
  { level: '1', role_id: normalId, created_at: 'created' },
  { level: '5', role_id: highId, created_at: 'created' },
  { level: '10', role_id: missingId, created_at: 'created' },
  { level: '15', role_id: managedId, created_at: 'created' },
];
const pool = {
  async query(sql, values) {
    const op = sql.trim().split(/\s+/)[0];
    assert.match(sql, /level_role_rewards/);
    dbCalls.push([op, ...values]);
    if (failDb) throw new Error('private database details');
    if (op === 'SELECT') return { rows: rewardRows };
    if (op === 'INSERT') return { rows: [{ level: String(values[1]), role_id: values[2], created_at: 'created' }] };
    if (op === 'DELETE') return { rowCount: removedCount };
    assert.fail('Unexpected query');
  },
};
function loadModule(relative, imports = {}) {
  const filename = path.join(__dirname, '..', relative);
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module: mod,
    process: { env: {} },
    require: name => imports[name] || { registerRoutes() {} },
  }, { filename });
  return mod.exports;
}
const store = loadModule('src/services/levelRewardStore.js', { '../db/pool': { pool } });
const permissions = loadModule('src/web/rolePermissions.js', { 'discord.js': { PermissionFlagsBits: { ManageRoles } } });
const legacy = loadModule('src/services/leveling.js', { './levelRewardStore': store, '../db/pool': { pool } });
for (const name of ['listLevelRewards', 'setLevelReward', 'deleteLevelReward']) {
  assert.equal(legacy[name], store[name], 'Existing leveling imports share the same store');
}

const handlers = new Map();
const app = {
  locals: {},
  disable() {},
  use() {},
  listen() {},
  ...Object.fromEntries(['get', 'put', 'post', 'patch', 'delete'].map(method => [
    method, (route, auth, handler) => {
      const key = method + ' ' + route;
      assert(!handlers.has(key), 'Duplicate route: ' + key);
      handlers.set(key, { auth, handler });
    },
  ])),
};
const express = () => app;
express.json = () => () => {};
const imports = {
  'discord.js': { ChannelType, PermissionFlagsBits: { ManageRoles } },
  './apiAuth': { requireToken },
  './guildContext': require('../src/web/guildContext'),
  './apiResponseSecurity': require('../src/web/apiResponseSecurity'),
  './rolePermissions': permissions,
  '../services/levelRewardStore': store,
  '../services/channelDelivery': require('../src/services/channelDelivery'),
};
const routes = loadModule('src/web/guildResourceRoutes.js', imports);
const api = loadModule('src/web/api.js', { ...imports, express, './guildResourceRoutes': routes });
api.startBotApi({ guilds: { cache: new Map([[guildId, guild], [otherGuildId, { id: otherGuildId, name: 'Other' }]]) } });

const base = '/api/guilds/:guildId';
const rewardPath = base + '/level-rewards';
const deletePath = rewardPath + '/:level';
async function invoke(method, route, { params = { guildId }, body } = {}) {
  const handler = handlers.get(method + ' ' + route);
  assert.ok(handler, method + ' ' + route + ' is registered by the real API');
  assert.equal(handler.auth, requireToken);
  const res = {
    code: 200,
    status(code) { this.code = code; return this; },
    json(value) { this.body = JSON.parse(JSON.stringify(value)); return this; },
  };
  await handler.handler({ app, params, body }, res);
  return res;
}
function success(res, expected) {
  assert.equal(res.code, 200);
  assert.ok(Number.isFinite(Date.parse(res.body.updatedAt)));
  assert.deepEqual(res.body, { ok: true, ...expected, updatedAt: res.body.updatedAt });
}
function error(res, status, message) {
  assert.equal(res.code, status);
  assert.deepEqual(res.body, { ok: false, error: message });
}
const expectedRole = (id, name, position, editable) => ({ id, name, color: '#112233', position, managed: false, editable });
const expectedRoles = [
  expectedRole(highId, 'Above me', 12, false),
  expectedRole(equalId, 'Equal', 10, false),
  expectedRole(tiedId, 'Reward A', 3, true),
  expectedRole(normalId, 'Reward Z', 3, true),
];
const invalidLevel = 'Reward level must be a whole number between 1 and 1000.';
const invalidValues = [undefined, null, '', ' ', 'no', 0, -1, 1001, 1.5, '5.5', NaN, Infinity, true, [], [5], {}];

async function test() {
  success(await invoke('get', '/api/guilds'), {
    guilds: [{ id: guildId, name: 'Test guild', icon: 'icon', memberCount: 15 }, { id: otherGuildId, name: 'Other', icon: null, memberCount: 0 }], total: 2,
  });
  const expectedChannels = [
    { id: 'free', name: 'Uncategorized', type: 0, typeName: 'text', parentId: null, parentName: null, position: 4, manageable: true },
    { id: 'a', name: 'A', type: 0, typeName: 'text', parentId: 'a', parentName: 'Alpha', position: 2, manageable: false },
    { id: 'b', name: 'B', type: 5, typeName: 'announcement', parentId: 'a', parentName: 'Alpha', position: 2, manageable: true },
    { id: 'forum', name: 'Forum', type: 15, typeName: 'forum', parentId: 'z', parentName: 'Zeta', position: 0, manageable: true },
  ];
  for (const fail of [true, false]) {
    failChannels = fail;
    success(await invoke('get', base + '/channels'), {
      guildId, total: 4,
      channels: expectedChannels.map(channel => ({
        ...channel, botPermissions: fail || channel.id === 'forum' ? null
          : { ...allDelivery, AttachFiles: channel.id !== 'a' },
      })),
    });
  }
  for (const fail of [true, false]) {
    failRoles = fail;
    success(await invoke('get', base + '/roles'), { guildId, roles: expectedRoles, total: 4 });
  }
  const rewards = [
    { level: 1, roleId: normalId, createdAt: 'created', roleName: 'Reward Z', roleEditable: true },
    { level: 5, roleId: highId, createdAt: 'created', roleName: 'Above me', roleEditable: false },
    { level: 10, roleId: missingId, createdAt: 'created', roleName: missingId, roleEditable: false },
    { level: 15, roleId: managedId, createdAt: 'created', roleName: managedId, roleEditable: false },
  ];
  success(await invoke('get', rewardPath), { guildId, rewards, total: 4 });
  assert.deepEqual(dbCalls.shift(), ['SELECT', guildId]);
  for (const level of [1, '5', 1000]) {
    success(await invoke('post', rewardPath, { body: { level, roleId: normalId } }), { guildId, reward: { ...rewards[0], level: Number(level) } });
    assert.deepEqual(dbCalls.shift(), ['INSERT', guildId, Number(level), normalId]);
  }
  for (const roleId of [guildId, managedId, missingId]) {
    error(await invoke('post', rewardPath, { body: { level: 5, roleId } }), 400, 'Role not found in this guild.');
  }
  for (const roleId of [highId, equalId]) {
    error(await invoke('post', rewardPath, { body: { level: 5, roleId } }), 400, 'This role is not editable by the bot.');
  }
  hasManageRoles = false;
  error(await invoke('post', rewardPath, { body: { level: 5, roleId: normalId } }), 400, 'This role is not editable by the bot.');
  hasManageRoles = true;
  failRoles = true;
  error(await invoke('post', rewardPath, { body: { level: 5, roleId: normalId } }), 503, 'Could not save level reward.');
  failRoles = false;
  freshRoles = new Map(roles);
  freshRoles.delete(normalId);
  error(await invoke('post', rewardPath, { body: { level: 5, roleId: normalId } }), 400, 'Role not found in this guild.');
  freshRoles = roles;
  assert.equal(dbCalls.length, 0, 'Uneditable or stale roles must not reach the store');

  for (const value of invalidValues) {
    const fetchesBefore = roleFetches;
    error(await invoke('post', rewardPath, { body: { level: value, roleId: normalId } }), 400, invalidLevel);
    error(await invoke('delete', deletePath, { params: { guildId, level: value } }), 400, invalidLevel);
    await assert.rejects(store.setLevelReward(guildId, value, normalId), { statusCode: 400, message: invalidLevel });
    await assert.rejects(store.deleteLevelReward(guildId, value), { statusCode: 400, message: invalidLevel });
    assert.equal(roleFetches, fetchesBefore, 'Invalid level must fail before Discord lookup');
    assert.equal(dbCalls.length, 0, 'Invalid level must never write or delete another row');
  }
  await assert.rejects(store.setLevelReward(guildId, 5, 'not a role'), { statusCode: 400, message: 'Invalid role ID.' });
  assert.equal(dbCalls.length, 0);
  for (const [level, count] of [['1', 1], ['1000', 0]]) {
    removedCount = count;
    success(await invoke('delete', deletePath, { params: { guildId, level } }), { guildId, level: Number(level), removed: Boolean(count) });
    assert.deepEqual(dbCalls.shift(), ['DELETE', guildId, Number(level)]);
  }

  for (const [method, target] of [['get', base + '/channels'], ['get', base + '/roles'], ['get', rewardPath], ['post', rewardPath], ['delete', deletePath]]) {
    error(await invoke(method, target, { params: { guildId: 'unknown', level: '5' }, body: { level: 5, roleId: normalId } }), 404, 'Guild not found.');
    assert.equal(dbCalls.length, 0);
  }

  failDb = true;
  for (const [method, target, verb] of [['get', rewardPath, 'load'], ['post', rewardPath, 'save'], ['delete', deletePath, 'delete']]) {
    error(await invoke(method, target, { params: { guildId, level: '5' }, body: { level: 5, roleId: normalId } }), 500, 'Could not ' + verb + ' level reward' + (verb === 'load' ? 's.' : '.'));
    assert.equal(dbCalls.length, 1);
    dbCalls.shift();
  }
  console.log('Guild resource API contracts passed (6 authenticated routes; channel filters, role hierarchy, strict reward levels, stale-role rejection, store compatibility)');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
