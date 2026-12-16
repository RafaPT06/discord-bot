const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const policy = require('../src/services/backupPolicy');

const guildId = '111111111111111111';
const channelId = '222222222222222222';
const otherGuild = '333333333333333333';
const otherChannel = '444444444444444444';
const env = { BACKUP_GUILD_ID: guildId, BACKUP_CHANNEL_ID: channelId, OWNER_ID: 'owner' };

assert.equal(policy.trustedBackupTarget({}), null);
assert.equal(policy.trustedBackupTarget({ BACKUP_GUILD_ID: guildId }), null);
assert.equal(policy.isTrustedBackupTarget(guildId, channelId, env), true);
assert.equal(policy.isTrustedBackupTarget(otherGuild, channelId, env), false);
assert.equal(policy.isTrustedBackupTarget(guildId, otherChannel, env), false);
assert.throws(() => policy.assertTrustedBackupTarget(guildId, otherChannel, env), error => error.statusCode === 403);
assert.equal(policy.isBackupOwner('owner', env), true);
assert.equal(policy.isBackupOwner('manager', env), false);
assert.equal(policy.isBackupOwner('', {}), false);

let dumps = 0, sends = 0, fetches = 0, dbCalls = 0;
const channel = {
  id: channelId, guildId, type: 0,
  guild: { roles: { everyone: {} } },
  permissionsFor: () => ({ has: () => false }),
  send: async () => { sends++; },
};
const client = { channels: { fetch: async () => { fetches++; return channel; } } };
class Embed {
  setTitle() { return this; } setColor() { return this; }
  setDescription() { return this; } setFooter() { return this; }
}
const mod = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/services/backupScheduler.js'), 'utf8'), {
  module: mod, Buffer, Date, console, process: { env },
  require(name) {
    if (name === 'discord.js') return { AttachmentBuilder: class {}, EmbedBuilder: Embed, ChannelType: { GuildText: 0 }, PermissionFlagsBits: { ViewChannel: 1024n } };
    if (name === '../db/pool') return { pool: { query: async () => { dbCalls++; return { rows: [] }; } } };
    if (name === '../utils/brandColors') return { BRAND_COLORS: { backup: 1 } };
    if (name === './backupDump') return { dumpAllTables: async () => { dumps++; return { meta: { tables: [] }, data: {} }; } };
    if (name === './backupPolicy') return {
      trustedBackupTarget: () => policy.trustedBackupTarget(env),
      isTrustedBackupTarget: (g, c) => policy.isTrustedBackupTarget(g, c, env),
      assertTrustedBackupTarget: (g, c) => policy.assertTrustedBackupTarget(g, c, env),
    };
    throw new Error('Unexpected dependency: ' + name);
  },
});
const scheduler = mod.exports;
(async () => {
  delete env.BACKUP_CHANNEL_ID;
  assert.equal(await scheduler.sendBackupToChannel(client, channelId), false);
  assert.equal(fetches, 0);
  env.BACKUP_CHANNEL_ID = channelId;
  assert.equal(await scheduler.sendBackupToChannel(client, otherChannel), false);
  assert.equal(fetches, 0);
  channel.guildId = otherGuild;
  assert.equal(await scheduler.sendBackupToChannel(client, channelId), false);
  channel.guildId = guildId;
  channel.permissionsFor = () => ({ has: () => true });
  assert.equal(await scheduler.sendBackupToChannel(client, channelId), false);
  assert.equal(dumps, 0);
  assert.equal(sends, 0);
  channel.permissionsFor = () => ({ has: () => false });
  assert.equal(await scheduler.sendBackupToChannel(client, channelId), true);
  assert.equal(dumps, 1);
  assert.equal(sends, 1);
  await assert.rejects(() => scheduler.setBackupChannel(otherGuild, channelId), error => error.statusCode === 403);
  assert.equal(dbCalls, 0);
  // A stale row cannot be considered due, even when marked enabled.
  assert.equal(scheduler.getNextDueAt({ guild_id: otherGuild, channel_id: channelId, enabled: true }), null);
  assert.ok(scheduler.getNextDueAt({ guild_id: guildId, channel_id: channelId, enabled: true }));
  // A custom permission row must not delegate full-database operations.
  const permissions = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/services/commandPerms.js'), 'utf8'), {
    module: permissions, process: { env },
    require(name) {
      if (name === '../db/pool') return { pool: { query: async () => { throw new Error('Strict owner commands must not consult permission overrides'); } } };
      if (name === './editImageAccess') return { isUserAllowedForEditImage: async () => false };
      throw new Error('Unexpected dependency: ' + name);
    },
  });
  for (const command of ['set_backup_channel', 'show_backup_channel', 'reset_backup_channel', 'test_backup', 'simulate_backup']) {
    assert.equal(await permissions.exports.canRunCommand({ guildId, user: { id: 'manager' }, memberPermissions: { has: () => true } }, command), false);
    assert.equal(await permissions.exports.canRunCommand({ guildId, user: { id: 'owner' } }, command), true);
  }
  console.log('Backup destination and delivery containment tests passed');
})().catch(err => { console.error(err); process.exitCode = 1; });
