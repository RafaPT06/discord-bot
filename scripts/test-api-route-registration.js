const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Isolate registration from the live Discord client and database services.
const expected = [
  { module: "systemChannelRoutes", routes: [["put", "/api/guilds/:guildId/system-destinations/:key"]] },
  { module: "panelActivityRoutes", routes: [["get", "/api/guilds/:guildId/panel-activity"]] },
  {
    module: "panelDiagnosticsRoutes",
    routes: [["get", "/api/guilds/:guildId/panel-diagnostics"]],
  },
  {
    "module": "roleCreationPatch",
    "routes": [
      [
        "post",
        "/api/guilds/:guildId/roles"
      ]
    ]
  },
  {
    "module": "roleDeletionPatch",
    "routes": [
      [
        "delete",
        "/api/guilds/:guildId/roles/:roleId"
      ]
    ]
  },
  {
    "module": "dashboardRoleListPatch",
    "routes": [
      [
        "get",
        "/api/guilds/:guildId/dashboard-roles"
      ]
    ]
  },
  {
    "module": "starboardDashboardPatch",
    "routes": [
      [
        "get",
        "/api/guilds/:guildId/starboard"
      ],
      [
        "put",
        "/api/guilds/:guildId/starboard"
      ]
    ]
  },
  {
    "module": "backupDashboardPatch",
    "routes": [
      [
        "get",
        "/api/guilds/:guildId/backups"
      ],
      [
        "put",
        "/api/guilds/:guildId/backups"
      ],
      [
        "post",
        "/api/guilds/:guildId/backups/run"
      ]
    ]
  },
  {
    "module": "serverLayoutDashboardPatch",
    "routes": [
      [
        "get",
        "/api/guilds/:guildId/music/player/search"
      ],
      [
        "get",
        "/api/guilds/:guildId/music/player"
      ],
      [
        "post",
        "/api/guilds/:guildId/music/player/queue"
      ],
      [
        "post",
        "/api/guilds/:guildId/music/player/control"
      ],
      [
        "get",
        "/api/guilds/:guildId/music/voice"
      ],
      [
        "post",
        "/api/guilds/:guildId/music/voice/join"
      ],
      [
        "post",
        "/api/guilds/:guildId/music/voice/leave"
      ],
      [
        "get",
        "/api/guilds/:guildId/layout"
      ],
      [
        "get",
        "/api/guilds/:guildId/layout/snapshots"
      ],
      [
        "post",
        "/api/guilds/:guildId/layout/snapshots"
      ],
      [
        "get",
        "/api/guilds/:guildId/layout/snapshots/:snapshotId"
      ],
      [
        "get",
        "/api/guilds/:guildId/layout/snapshots/:snapshotId/diff"
      ],
      [
        "get",
        "/api/guilds/:guildId/layout/snapshots/:snapshotId/restore-preflight"
      ]
    ]
  },
  {
    "module": "avatarTrackerRoutes",
    "routes": [
      [
        "get",
        "/api/guilds/:guildId/avatar-trackers"
      ],
      [
        "post",
        "/api/guilds/:guildId/avatar-trackers"
      ],
      [
        "patch",
        "/api/guilds/:guildId/avatar-trackers/:userId"
      ],
      [
        "delete",
        "/api/guilds/:guildId/avatar-trackers/:userId"
      ]
    ]
  }
];
const { requireToken } = require('../src/web/apiAuth');
const actual = [];
for (const entry of expected) {
  const filename = path.join(__dirname, '../src/web', entry.module + '.js');
  const mod = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module: mod,
    require: (name) => name === './apiAuth' ? { requireToken } : ({}),
  }, { filename });
  const app = Object.fromEntries(['get', 'put', 'post', 'patch', 'delete'].map(method => [
    method, (route, auth, handler) => {
      assert.equal(auth, requireToken);
      assert.equal(typeof handler, 'function');
      actual.push([method, route]);
    },
  ]));
  assert.equal(typeof mod.exports.registerRoutes, 'function');
  mod.exports.registerRoutes(app);
}
assert.deepEqual(actual, expected.flatMap(entry => entry.routes));
assert.equal(new Set(actual.map(route => route.join(' '))).size, actual.length);
console.log('API route registration regression tests passed');

// Exercise the actual preview route's color selection without a Discord
// connection, database, or native Canvas dependency.
async function testPreviewAccents() {
  const { BRAND_COLORS } = require('../src/utils/brandColors');
  const filename = path.join(__dirname, '../src/web/api.js');
  const mod = { exports: {} };
  const rendered = [];
  let previewHandler, commandsHandler;
  const commandPolicy = { exports: {} };
  const policyFile = path.join(__dirname, '../src/services/commandPerms.js');
  vm.runInNewContext(fs.readFileSync(policyFile, 'utf8'), { module: commandPolicy, require: () => ({}) }, { filename: policyFile });
  const image = Buffer.from('preview');
  const app = {
    locals: {},
    disable() {},
    use() {},
    listen() {},
    ...Object.fromEntries(['get', 'put', 'post', 'patch', 'delete'].map(method => [
      method, (route, auth, handler) => {
        if (route === '/api/commands') {
          assert.equal(method, 'get');
          assert.equal(auth, requireToken);
          commandsHandler = handler;
        }
        if (route === '/api/previews/:kind') {
          assert.equal(method, 'post');
          assert.equal(auth, requireToken);
          previewHandler = handler;
        }
      },
    ])),
  };
  const render = async options => {
    rendered.push(options);
    return image;
  };
  const express = () => app;
  express.json = () => () => {};
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module: mod,
    process: { env: {} },
    require(name) {
      if (name === 'express') return express;
      if (name === './apiAuth') return { requireToken };
      if (name === './apiResponseSecurity') return require('../src/web/apiResponseSecurity');
      if (name === '../utils/brandColors') return { BRAND_COLORS };
      if (name === '../services/commandPerms') return commandPolicy.exports;
      if (name === '../utils/levelCard') return {
        createMemberEventCardBuffer: render,
        createLevelCardBuffer: render,
      };
      return { registerRoutes() {} };
    },
  }, { filename });
  const examples = [
    ['set_bubble_status', 'owner'], ['set_backup_channel', 'owner'],
    ['show_backup_channel', 'owner'], ['simulate_backup', 'owner'],
    ['edit_image', 'restricted'], ['presence', 'owner'], ['roblox_status', 'owner'],
    ['deploy_test', 'admin'], ['warn', 'admin'], ['clear_warnings', 'admin'],
    ['warnings', 'admin'], ['feed_test', 'admin'], ['voice', 'admin'],
    ['todo_add', 'admin'], ['set_card_background', 'admin'], ['set_level_channel', 'admin'],
    ['suggest', 'public'], ['ping', 'public'], ['level', 'public'], ['new_command', 'admin', '8'],
  ];
  const commands = new Map(examples.map(([name, _visibility, permissions]) => [name, {
    data: { toJSON: () => ({ name, description: `${name} description`, default_member_permissions: permissions }) },
  }]));
  mod.exports.startBotApi({ commands });
  assert.equal(typeof commandsHandler, 'function');
  let response;
  commandsHandler({}, { json(value) { response = value; } });
  assert.equal(response.total, examples.length);
  for (const [name, visibility] of examples) {
    const command = response.commands.find(entry => entry.name === name);
    assert.equal(command.visibility, visibility, name);
    assert.ok(command.accessDescription.length > 10, name);
  }
  assert.match(response.commands.find(entry => entry.name === 'edit_image').accessDescription, /explicitly approved/);
  assert.match(response.commands.find(entry => entry.name === 'suggest').accessDescription, /Manage Server/);
  console.log('Command access metadata regression tests passed');
  assert.equal(typeof previewHandler, 'function');
  for (const [kind, fallback] of [
    ['welcome', BRAND_COLORS.welcome],
    ['goodbye', BRAND_COLORS.goodbye],
    ['level-up', BRAND_COLORS.leveling],
  ]) {
    for (const [payload, expected] of [
      [{}, fallback],
      [{ accentColor: null }, fallback],
      [{ accentColor: '' }, fallback],
      [{ accentColor: 'not a color' }, fallback],
      [{ accentColor: false }, fallback],
      [{ accentColor: 0 }, 0],
      [{ accentColor: 0x7c3aed }, 0x7c3aed],
      [{ accentColor: 0x5865f2 }, 0x5865f2],
      [{ accentColor: '16777215' }, 0xffffff],
    ]) {
      let response;
      await previewHandler({ params: { kind }, body: payload }, {
        setHeader() {},
        send(value) { response = value; },
        status(code) { assert.fail(`Unexpected preview response: ${code}`); },
      });
      assert.equal(response, image);
      assert.equal(rendered.at(-1).accentColor, expected, kind);
    }
  }
  assert.equal(rendered.length, 27);
  console.log('Preview route accent regression tests passed');
}
testPreviewAccents().catch(error => { console.error(error); process.exitCode = 1; });

// Exercise the real settings module through startBotApi, with only the domain
// services and unrelated route modules stubbed. No Discord or database writes.
async function testCoreSettingsRoutes() {
  const cases = [
    {
      path: 'leveling', service: 'Level', label: 'leveling',
      defaults: { enabled: true, channelId: null, xpPerMessage: 15, cooldownSeconds: 60, stackRoles: true, updatedAt: null },
      row: { enabled: false, channel_id: 'channel', xp_min: '42', cooldown_seconds: 120, stack_roles: false, updated_at: 'saved' },
      expected: { enabled: false, channelId: 'channel', xpPerMessage: 42, cooldownSeconds: 120, stackRoles: false, updatedAt: 'saved' },
    },
    {
      path: 'welcome', service: 'Welcome', label: 'welcome',
      defaults: { welcomeEnabled: true, goodbyeEnabled: true, welcomeChannelId: null, goodbyeChannelId: null, welcomeMessage: '', goodbyeMessage: '', welcomeStyle: 'Custom Card (Modern)', goodbyeStyle: 'Text only', showMember: true, showAvatar: true, updatedAt: null },
      row: { welcome_enabled: false, goodbye_enabled: false, welcome_channel_id: 'welcome', goodbye_channel_id: 'goodbye', welcome_message: 'Hello', goodbye_message: 'Bye', welcome_style: 'Text only', goodbye_style: 'Custom Card (Modern)', show_member: false, show_avatar: false, updated_at: 'saved' },
      expected: { welcomeEnabled: false, goodbyeEnabled: false, welcomeChannelId: 'welcome', goodbyeChannelId: 'goodbye', welcomeMessage: 'Hello', goodbyeMessage: 'Bye', welcomeStyle: 'Text only', goodbyeStyle: 'Custom Card (Modern)', showMember: false, showAvatar: false, updatedAt: 'saved' },
    },
    {
      path: 'logs', service: 'Log', label: 'log',
      defaults: { enabled: false, channelId: null, messageEvents: true, memberEvents: true, moderationEvents: true, voiceEvents: false, updatedAt: null },
      row: { enabled: true, channel_id: 'logs', message_events: false, member_events: false, moderation_events: false, voice_events: true, updated_at: 'saved' },
      expected: { enabled: true, channelId: 'logs', messageEvents: false, memberEvents: false, moderationEvents: false, voiceEvents: true, updatedAt: 'saved' },
    },
    {
      path: 'moderation', service: 'Moderation', label: 'moderation',
      defaults: { enabled: false, warningsEnabled: true, automodEnabled: false, modLogChannelId: null, blockedWords: '', antiSpam: false, linkFilter: false, inviteFilter: false, updatedAt: null },
      row: { enabled: true, warnings_enabled: false, automod_enabled: true, mod_log_channel_id: 'modlog', blocked_words: 'word', anti_spam: true, link_filter: true, invite_filter: true, updated_at: 'saved' },
      expected: { enabled: true, warningsEnabled: false, automodEnabled: true, modLogChannelId: 'modlog', blockedWords: 'word', antiSpam: true, linkFilter: true, inviteFilter: true, updatedAt: 'saved' },
    },
  ];

  const calls = [];
  let row = {}, failure = null;
  const services = {};
  for (const { service } of cases) {
    for (const action of ['get', 'update']) {
      const key = action + service + 'Settings';
      services[key] = async (...args) => {
        calls.push([key, ...args]);
        if (failure) throw failure;
        return row;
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

  function loadModule(filename, imports) {
    const mod = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
      module: mod,
      process: { env: {} },
      require: name => imports[name] || { registerRoutes() {} },
    }, { filename });
    return mod.exports;
  }
  const imports = {
    './apiAuth': { requireToken },
    './guildContext': require('../src/web/guildContext'),
    './apiResponseSecurity': require('../src/web/apiResponseSecurity'),
    '../services/leveling': services,
    '../services/welcome': services,
    '../services/serverSettings': services,
  };
  const core = loadModule(path.join(__dirname, '../src/web/coreSettingsRoutes.js'), imports);
  const api = loadModule(path.join(__dirname, '../src/web/api.js'), {
    ...imports, express, './coreSettingsRoutes': core,
  });
  const guildId = '123456789012345678';
  api.startBotApi({ guilds: { cache: new Map([[guildId, { id: guildId }]]) } });

  async function invoke(path, method, params = { guildId }, body) {
    const route = handlers.get(method + ' /api/guilds/:guildId/' + path);
    assert.ok(route, method + ' ' + path + ' is registered by the real API');
    assert.equal(route.auth, requireToken);
    const res = {
      code: 200,
      status(code) { this.code = code; return this; },
      json(value) { this.body = JSON.parse(JSON.stringify(value)); return this; },
    };
    await route.handler({ app, params, body }, res);
    return res;
  }
  function assertSuccess(res, expected) {
    assert.equal(res.code, 200);
    assert.ok(Number.isFinite(Date.parse(res.body.updatedAt)));
    assert.deepEqual(res.body, { ok: true, guildId, settings: expected, updatedAt: res.body.updatedAt });
  }

  for (const test of cases) {
    const { path, service, label, defaults, expected } = test;
    row = {};
    assertSuccess(await invoke(path, 'get'), defaults);
    assert.deepEqual(calls.pop(), ['get' + service + 'Settings', guildId]);
    row = test.row;
    assertSuccess(await invoke(path, 'get'), expected);
    assert.deepEqual(calls.pop(), ['get' + service + 'Settings', guildId]);
    const patch = { ...expected };
    assertSuccess(await invoke(path, 'put', { guildId }, patch), expected);
    assert.deepEqual(calls.pop(), ['update' + service + 'Settings', guildId, patch]);
    assertSuccess(await invoke(path, 'put'), expected);
    assert.deepEqual(JSON.parse(JSON.stringify(calls.pop())), ['update' + service + 'Settings', guildId, {}]);

    for (const method of ['get', 'put']) {
      const missing = await invoke(path, method, { guildId: 'missing' }, patch);
      assert.equal(missing.code, 404);
      assert.deepEqual(missing.body, { ok: false, error: 'Guild not found.' });
      assert.equal(calls.length, 0, 'Unknown guild must not reach service');

      failure = Object.assign(new Error('Invalid settings.'), { statusCode: 400 });
      const invalid = await invoke(path, method);
      assert.equal(invalid.code, 400);
      assert.deepEqual(invalid.body, { ok: false, error: 'Invalid settings.' });
      calls.pop();

      failure = new Error('internal database details');
      const failed = await invoke(path, method);
      assert.equal(failed.code, 500);
      assert.deepEqual(failed.body, { ok: false, error: 'Could not ' + (method === 'get' ? 'load' : 'save') + ' ' + label + ' settings.' });
      calls.pop();
      failure = null;
    }
  }
  assert.equal(calls.length, 0);
  console.log('Core dashboard settings API contract tests passed (8 authenticated routes)');
}
testCoreSettingsRoutes().catch(error => { console.error(error); process.exitCode = 1; });
