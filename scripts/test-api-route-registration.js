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
