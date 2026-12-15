const { pool } = require('./pool');

async function listGuildTrackers(guildId) {
  const { rows } = await pool.query('SELECT roblox_user_id AS "userId", roblox_username AS username, channel_id AS "channelId", enabled FROM roblox_avatar_trackers WHERE guild_id=$1 ORDER BY roblox_username', [guildId]);
  return rows;
}

async function upsertTracker(guildId, userId, username, channelId) {
  await pool.query(`INSERT INTO roblox_avatar_trackers (guild_id, roblox_user_id, roblox_username, channel_id, enabled) VALUES ($1,$2,$3,$4,TRUE)
    ON CONFLICT (guild_id,roblox_user_id) DO UPDATE SET roblox_username=EXCLUDED.roblox_username,channel_id=EXCLUDED.channel_id,enabled=TRUE,updated_at=NOW()`, [guildId, userId, username, channelId]);
}

async function updateTracker(guildId, userId, channelId, enabled) {
  const { rowCount } = await pool.query('UPDATE roblox_avatar_trackers SET channel_id=$3, enabled=$4, updated_at=NOW() WHERE guild_id=$1 AND roblox_user_id=$2', [guildId, userId, channelId, enabled]);
  return rowCount;
}

async function deleteTracker(guildId, userId) {
  await pool.query('DELETE FROM roblox_avatar_trackers WHERE guild_id=$1 AND roblox_user_id=$2', [guildId, userId]);
}

async function listEnabledTrackers() {
  const { rows } = await pool.query('SELECT * FROM roblox_avatar_trackers WHERE enabled=TRUE');
  return rows;
}

async function initializeSnapshot(guildId, userId, snapshot, image) {
  await pool.query('UPDATE roblox_avatar_trackers SET avatar_snapshot=$3::jsonb, avatar_image=$4, updated_at=NOW() WHERE guild_id=$1 AND roblox_user_id=$2 AND avatar_snapshot IS NULL', [guildId, userId, snapshot, image]);
}

async function initializeImage(guildId, userId, image) {
  await pool.query('UPDATE roblox_avatar_trackers SET avatar_image=$3 WHERE guild_id=$1 AND roblox_user_id=$2 AND avatar_image IS NULL', [guildId, userId, image]);
}

async function updateSnapshot(guildId, userId, snapshot, image) {
  await pool.query('UPDATE roblox_avatar_trackers SET avatar_snapshot=$3::jsonb, avatar_image=$4, updated_at=NOW() WHERE guild_id=$1 AND roblox_user_id=$2', [guildId, userId, snapshot, image]);
}

module.exports = {
  listGuildTrackers, upsertTracker, updateTracker, deleteTracker,
  listEnabledTrackers, initializeSnapshot, initializeImage, updateSnapshot,
};
