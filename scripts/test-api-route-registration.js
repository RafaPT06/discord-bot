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
