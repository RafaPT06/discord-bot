const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { requireToken } = require('../src/web/apiAuth');

const guildId = '123456789012345678';
const ownerId = '100000000000000001';
const managerId = '100000000000000002';
const secondManagerId = '100000000000000003';
const memberId = '100000000000000004';
const externalId = '100000000000000005';
const missingId = '100000000000000006';
const botId = '100000000000000007';
const newId = '100000000000000008';
const ManageGuild = 32n;
const user = (id, name, bot = false) => ({
  id, username: name, tag: name + '#0001', bot,
  displayAvatarURL(options) { assert.equal(options.size, 64); return 'avatar:' + id; },
});
const member = (id, name, displayName, manager = false, bot = false) => ({
  id, user: user(id, name, bot), displayName,
  permissions: { has: flag => manager && flag === ManageGuild },
});
const owner = member(ownerId, 'owner', 'Owner', true);
const manager = member(managerId, 'manager', 'Z Manager', true);
const secondManager = member(secondManagerId, 'secondManager', 'A Manager', true);
const regular = member(memberId, 'regular', 'Regular nickname');
const bot = member(botId, 'robot', 'Robot', true, true);
const cache = new Map([owner, manager, secondManager, regular, bot].map(m => [m.id, m]));
const external = user(externalId, 'external');
let failMember = false;
let failSearch = false;
let failAllMembers = true;
let lastSearch;
const searchCalls = [];
const guild = {
  id: guildId,
  members: {
    cache,
    async fetch(id) {
      if (!id) {
        if (failAllMembers) throw new Error('member refresh unavailable');
        return cache;
      }
      if (!cache.has(id) || (failMember && id === memberId)) throw new Error('member unavailable');
      return cache.get(id);
    },
    async search(options) {
      searchCalls.push(options);
      lastSearch = options;
      if (failSearch) throw new Error('search unavailable');
      return new Map([[regular.id, regular], [bot.id, bot]]);
    },
  },
};
const client = {
  guilds: { cache: new Map([[guildId, guild]]) },
  application: { owner: { id: ownerId } },
  users: {
    async fetch(id) {
      if (id === externalId) return external;
      if (id === memberId) return regular.user;
      if (id === botId) return bot.user;
      throw new Error('user unavailable');
    },
  },
};

function loadModule(relative, imports, env = {}) {
  const filename = path.join(__dirname, '..', relative);
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module: mod,
    process: { env },
    require: name => imports[name] || { registerRoutes() {} },
  }, { filename });
  return mod.exports;
}

const calls = [];
const kinds = [
  { path: 'image-access', suffix: 'EditImageAccessUser', loadLabel: 'image access', userLabel: 'image access user', message: 'This user already has default access.' },
  { path: 'moderation-access', suffix: 'ModerationBypassUser', loadLabel: 'moderation access', userLabel: 'moderation bypass user', message: 'This user already has default moderation bypass.' },
];
const rows = [
  { user_id: ownerId, added_by: managerId, created_at: 'owner timestamp' },
  { user_id: managerId, added_by: ownerId, created_at: 'manager timestamp' },
  { user_id: memberId, added_by: ownerId, created_at: 'member timestamp' },
  { user_id: externalId, added_by: managerId, created_at: 'external timestamp' },
  { user_id: missingId, added_by: null, created_at: 'missing timestamp' },
];
let failStore = false;
let removed = true;
const services = {};
for (const { suffix } of kinds) {
  for (const [action, result] of [['list', () => rows], ['add', () => undefined], ['remove', () => removed]]) {
    const key = action + suffix + (action === 'list' ? 's' : '');
    services[key] = async (...args) => {
      calls.push([key, ...args]);
      if (failStore) throw new Error('private database details');
      return result();
    };
  }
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
  'discord.js': { PermissionFlagsBits: { ManageGuild } },
  './apiAuth': { requireToken },
  './guildContext': require('../src/web/guildContext'),
  '../services/editImageAccess': services,
  '../services/moderationAccess': services,
};
const identity = loadModule('src/services/dashboardAccessUsers.js', imports);
const routes = loadModule('src/web/dashboardAccessRoutes.js', {
  ...imports, '../services/dashboardAccessUsers': identity,
});
const api = loadModule('src/web/api.js', { ...imports, express, './dashboardAccessRoutes': routes });
api.startBotApi(client);

async function invoke(method, route, { params = { guildId }, body, query = {} } = {}) {
  const handler = handlers.get(method + ' ' + route);
  assert.ok(handler, method + ' ' + route + ' is registered by the real API');
  assert.equal(handler.auth, requireToken);
  const res = {
    code: 200,
    status(code) { this.code = code; return this; },
    json(value) { this.body = JSON.parse(JSON.stringify(value)); return this; },
  };
  await handler.handler({ app, params, body, query }, res);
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
function expectedIdentity(id, username, displayName, source, removable) {
  return { userId: id, username, displayName, avatarUrl: username ? 'avatar:' + id : null, source, removable };
}

async function test() {
  success(await invoke('get', '/api/owner'), { ownerId });
  assert.equal(identity.getBotOwnerId({}), null);
  assert.equal(identity.getBotOwnerId({ application: { owner: { user: { id: ownerId } } } }), ownerId);
  assert.equal(loadModule('src/services/dashboardAccessUsers.js', imports, { OWNER_ID: managerId, BOT_OWNER_ID: secondManagerId }).getBotOwnerId(client), managerId);
  assert.equal(loadModule('src/services/dashboardAccessUsers.js', imports, { BOT_OWNER_ID: secondManagerId }).getBotOwnerId(client), secondManagerId);

  for (const kind of kinds) {
    const route = '/api/guilds/:guildId/' + kind.path;
    const delRoute = route + '/:userId';
    const expectedDefaults = [
      expectedIdentity(ownerId, 'owner#0001', 'Owner', 'bot_owner', false),
      expectedIdentity(secondManagerId, 'secondManager#0001', 'A Manager', 'manage_server', false),
      expectedIdentity(managerId, 'manager#0001', 'Z Manager', 'manage_server', false),
    ];
    const expectedManual = [
      { ...expectedIdentity(memberId, 'regular#0001', 'Regular nickname', 'manual', true), addedBy: ownerId, createdAt: 'member timestamp' },
      { ...expectedIdentity(externalId, 'external#0001', 'external#0001', 'manual', true), addedBy: managerId, createdAt: 'external timestamp' },
      { ...expectedIdentity(missingId, null, missingId, 'manual', true), addedBy: null, createdAt: 'missing timestamp' },
    ];
    success(await invoke('get', route), { guildId, defaultUsers: expectedDefaults, users: expectedManual, total: 6, manualTotal: 3, defaultTotal: 3 });
    assert.deepEqual(calls.shift(), ['list' + kind.suffix + 's', guildId]);
    for (const userId of [ownerId, managerId, secondManagerId]) {
      success(await invoke('post', route, { body: { userId } }), { guildId, userId, defaultAccess: true, message: kind.message });
      assert.equal(calls.length, 0, 'Default access must never create a manual grant');
    }
    success(await invoke('post', route, { body: { userId: ' ' + newId + ' ', addedBy: ownerId } }), { guildId, userId: newId });
    assert.deepEqual(calls.shift(), ['add' + kind.suffix, guildId, newId, ownerId]);
    success(await invoke('post', route, { body: { userId: newId } }), { guildId, userId: newId });
    assert.deepEqual(calls.shift(), ['add' + kind.suffix, guildId, newId, null]);
    for (const result of [true, false]) {
      removed = result;
      success(await invoke('delete', delRoute, { params: { guildId, userId: memberId } }), { guildId, userId: memberId, removed: result });
      assert.deepEqual(calls.shift(), ['remove' + kind.suffix, guildId, memberId]);
    }
    // A direct deletion only removes the manual row; default permissions are independent.
    removed = true;
    success(await invoke('delete', delRoute, { params: { guildId, userId: managerId } }), { guildId, userId: managerId, removed: true });
    assert.deepEqual(calls.shift(), ['remove' + kind.suffix, guildId, managerId]);
    for (const invalid of ['', 'abc', '123']) {
      error(await invoke('post', route, { body: { userId: invalid } }), 400, 'Invalid Discord user ID.');
      error(await invoke('delete', delRoute, { params: { guildId, userId: invalid } }), 400, 'Invalid Discord user ID.');
    }
    for (const [method, target, verb] of [['get', route, 'load'], ['post', route, 'add'], ['delete', delRoute, 'remove']]) {
      error(await invoke(method, target, { params: { guildId: 'unknown', userId: newId }, body: { userId: newId } }), 404, 'Guild not found.');
      assert.equal(calls.length, 0);
      failStore = true;
      error(await invoke(method, target, { params: { guildId, userId: newId }, body: { userId: newId } }), 500, 'Could not ' + verb + ' ' + (verb === 'load' ? kind.loadLabel : kind.userLabel) + '.');
      assert.equal(calls.length, 1);
      const expectedCall = verb === 'load' ? ['list' + kind.suffix + 's', guildId] : verb === 'add' ? ['add' + kind.suffix, guildId, newId, null] : ['remove' + kind.suffix, guildId, newId];
      assert.deepEqual(calls.shift(), expectedCall);
      failStore = false;
    }
  }

  const search = '/api/guilds/:guildId/users/search';
  const regularResult = { userId: memberId, username: 'regular#0001', displayName: 'Regular nickname', avatarUrl: 'avatar:' + memberId };
  success(await invoke('get', search, { query: { q: '  ' } }), { guildId, users: [], total: 0 });
  assert.equal(searchCalls.length, 0);
  success(await invoke('get', search, { query: { query: 'regular', limit: 100 } }), { guildId, users: [regularResult], total: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(lastSearch)), { query: 'regular', limit: 25 });
  success(await invoke('get', search, { query: { q: memberId, limit: 1 } }), { guildId, users: [regularResult], total: 1 });
  failMember = true;
  success(await invoke('get', search, { query: { q: memberId } }), { guildId, users: [{ ...regularResult, displayName: 'regular' }], total: 1 });
  failMember = false;
  failSearch = true;
  success(await invoke('get', search, { query: { q: 'nickname' } }), { guildId, users: [regularResult], total: 1 });
  success(await invoke('get', search, { query: { q: 'robot' } }), { guildId, users: [], total: 0 });
  success(await invoke('get', search, { query: { q: externalId } }), { guildId, users: [{ userId: externalId, username: 'external#0001', displayName: 'external', avatarUrl: 'avatar:' + externalId }], total: 1 });
  error(await invoke('get', search, { params: { guildId: 'unknown' } }), 404, 'Guild not found.');
  console.log('Dashboard access contracts passed (8 authenticated routes; default/manual grants, store separation, user-search deduplication and cache fallback)');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
