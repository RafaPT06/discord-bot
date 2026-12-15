const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const calls = [];
const rows = [{ userId: '123' }];
const moduleStub = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/db/avatarTrackers.js'), 'utf8'), {
  module: moduleStub,
  require(name) {
    assert.equal(name, './pool');
    return { pool: { async query(sql, params) {
      calls.push({ sql, params: params && Array.from(params) });
      return { rows, rowCount: 1 };
    } } };
  },
});
const store = moduleStub.exports;
(async () => {
  const image = Buffer.from('image');
  assert.equal(await store.listGuildTrackers('g'), rows);
  await store.upsertTracker('g', 'u', 'name', 'channel');
  assert.equal(await store.updateTracker('g', 'u', 'channel', false), 1);
  await store.deleteTracker('g', 'u');
  assert.equal(await store.listEnabledTrackers(), rows);
  await store.initializeSnapshot('g', 'u', '{}', image);
  await store.initializeImage('g', 'u', image);
  await store.updateSnapshot('g', 'u', '{}', image);
  assert.deepEqual(calls.map(c => c.params), [
    ['g'], ['g', 'u', 'name', 'channel'], ['g', 'u', 'channel', false], ['g', 'u'],
    undefined, ['g', 'u', '{}', image], ['g', 'u', image], ['g', 'u', '{}', image],
  ]);
  assert.match(calls[0].sql, /WHERE guild_id=\$1/);
  assert.match(calls[1].sql, /ON CONFLICT \(guild_id,roblox_user_id\)/);
  assert.match(calls[2].sql, /WHERE guild_id=\$1 AND roblox_user_id=\$2/);
  assert.match(calls[3].sql, /WHERE guild_id=\$1 AND roblox_user_id=\$2/);
  assert.match(calls[4].sql, /WHERE enabled=TRUE/);
  assert.match(calls[5].sql, /AND avatar_snapshot IS NULL/);
  assert.match(calls[6].sql, /AND avatar_image IS NULL/);
  assert.match(calls[7].sql, /WHERE guild_id=\$1 AND roblox_user_id=\$2/);
  console.log('Avatar tracker store regression tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
