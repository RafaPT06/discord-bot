const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Isolate registration from the live Discord client and database services.
const expected = [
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
  let previewHandler;
  const image = Buffer.from('preview');
  const app = {
    locals: {},
    use() {},
    listen() {},
    ...Object.fromEntries(['get', 'put', 'post', 'patch', 'delete'].map(method => [
      method, (route, auth, handler) => {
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
      if (name === '../utils/brandColors') return { BRAND_COLORS };
      if (name === '../utils/levelCard') return {
        createMemberEventCardBuffer: render,
        createLevelCardBuffer: render,
      };
      return { registerRoutes() {} };
    },
  }, { filename });
  mod.exports.startBotApi({});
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
