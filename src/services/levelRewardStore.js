const { pool } = require('../db/pool');

// Match the dashboard's documented 1–1000 whole-number range. Do not silently
// round or clamp a mutation to a different reward, particularly a deletion.
function normalizeRewardLevel(value) {
  const validType = typeof value === 'number' || typeof value === 'string';
  const level = validType ? Number(value) : NaN;
  if (!Number.isInteger(level) || level < 1 || level > 1000) {
    const err = new Error('Reward level must be a whole number between 1 and 1000.');
    err.statusCode = 400;
    throw err;
  }
  return level;
}

async function listLevelRewards(guildId) {
  const res = await pool.query(
    `SELECT level, role_id, created_at FROM level_role_rewards WHERE guild_id=$1 ORDER BY level ASC`,
    [guildId]
  );
  return res.rows.map((row) => ({
    level: Number(row.level),
    roleId: row.role_id,
    createdAt: row.created_at,
  }));
}

async function setLevelReward(guildId, level, roleId) {
  const safeLevel = normalizeRewardLevel(level);
  if (!/^\d{15,25}$/.test(String(roleId || ''))) {
    const err = new Error('Invalid role ID.');
    err.statusCode = 400;
    throw err;
  }
  const res = await pool.query(
    `INSERT INTO level_role_rewards (guild_id, level, role_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (guild_id, level) DO UPDATE SET role_id=EXCLUDED.role_id
     RETURNING level, role_id, created_at`,
    [guildId, safeLevel, String(roleId)]
  );
  const row = res.rows[0];
  return { level: Number(row.level), roleId: row.role_id, createdAt: row.created_at };
}

async function deleteLevelReward(guildId, level) {
  const safeLevel = normalizeRewardLevel(level);
  const res = await pool.query(
    `DELETE FROM level_role_rewards WHERE guild_id=$1 AND level=$2`,
    [guildId, safeLevel]
  );
  return res.rowCount > 0;
}

module.exports = { listLevelRewards, setLevelReward, deleteLevelReward, normalizeRewardLevel };
