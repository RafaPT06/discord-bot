const { pool } = require('../db/pool');
const { validateConfiguredChannel } = require('./channelDelivery');

function normalizeChannelId(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const clean = String(value).trim();
  if (!clean) return null;
  if (!/^\d{15,25}$/.test(clean)) {
    const err = new Error('Invalid channel ID.');
    err.statusCode = 400;
    throw err;
  }
  return clean;
}

function boolOr(current, value) {
  return typeof value === 'boolean' ? value : Boolean(current);
}

async function ensureLogTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS log_settings (
      guild_id TEXT PRIMARY KEY,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      channel_id TEXT,
      message_events BOOLEAN NOT NULL DEFAULT TRUE,
      member_events BOOLEAN NOT NULL DEFAULT TRUE,
      moderation_events BOOLEAN NOT NULL DEFAULT TRUE,
      voice_events BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE log_settings ADD COLUMN IF NOT EXISTS voice_events BOOLEAN NOT NULL DEFAULT FALSE;
  `);
}

async function getLogSettings(guildId) {
  await ensureLogTables();
  const res = await pool.query('SELECT * FROM log_settings WHERE guild_id=$1', [guildId]);
  return res.rows[0] || {
    guild_id: guildId,
    enabled: false,
    channel_id: null,
    message_events: true,
    member_events: true,
    moderation_events: true,
    voice_events: false,
    updated_at: null,
  };
}

async function updateLogSettings(guildId, settings = {}, guild = null) {
  await ensureLogTables();
  const current = await getLogSettings(guildId);
  const channelId = settings.channelId !== undefined ? normalizeChannelId(settings.channelId) : current.channel_id;
  const enabled = typeof settings.enabled === 'boolean' ? settings.enabled : current.enabled === true;
  const messageEvents = boolOr(current.message_events, settings.messageEvents);
  const memberEvents = boolOr(current.member_events, settings.memberEvents);
  const moderationEvents = boolOr(current.moderation_events, settings.moderationEvents);
  const voiceEvents = boolOr(current.voice_events, settings.voiceEvents);

  if (guild) await validateConfiguredChannel(guild, {
    channelId, previousId: current.channel_id, enabled, label: 'log channel', embeds: true,
  });

  const res = await pool.query(
    `INSERT INTO log_settings (guild_id, enabled, channel_id, message_events, member_events, moderation_events, voice_events, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (guild_id) DO UPDATE SET
       enabled=EXCLUDED.enabled,
       channel_id=EXCLUDED.channel_id,
       message_events=EXCLUDED.message_events,
       member_events=EXCLUDED.member_events,
       moderation_events=EXCLUDED.moderation_events,
       voice_events=EXCLUDED.voice_events,
       updated_at=NOW()
     RETURNING *`,
    [guildId, enabled, channelId, messageEvents, memberEvents, moderationEvents, voiceEvents]
  );
  return res.rows[0] || getLogSettings(guildId);
}

async function ensureModerationTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS moderation_settings (
      guild_id TEXT PRIMARY KEY,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      warnings_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      automod_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      mod_log_channel_id TEXT,
      blocked_words TEXT NOT NULL DEFAULT '',
      anti_spam BOOLEAN NOT NULL DEFAULT FALSE,
      link_filter BOOLEAN NOT NULL DEFAULT FALSE,
      invite_filter BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE moderation_settings ADD COLUMN IF NOT EXISTS anti_spam BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE moderation_settings ADD COLUMN IF NOT EXISTS link_filter BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE moderation_settings ADD COLUMN IF NOT EXISTS invite_filter BOOLEAN NOT NULL DEFAULT FALSE;
  `);
}

async function getModerationSettings(guildId) {
  await ensureModerationTables();
  const res = await pool.query('SELECT * FROM moderation_settings WHERE guild_id=$1', [guildId]);
  return res.rows[0] || {
    guild_id: guildId,
    enabled: false,
    warnings_enabled: true,
    automod_enabled: false,
    mod_log_channel_id: null,
    blocked_words: '',
    anti_spam: false,
    link_filter: false,
    invite_filter: false,
    updated_at: null,
  };
}

async function updateModerationSettings(guildId, settings = {}, guild = null) {
  await ensureModerationTables();
  const current = await getModerationSettings(guildId);
  const modLogChannelId = settings.modLogChannelId !== undefined ? normalizeChannelId(settings.modLogChannelId) : current.mod_log_channel_id;
  const enabled = typeof settings.enabled === 'boolean' ? settings.enabled : current.enabled === true;
  const warningsEnabled = boolOr(current.warnings_enabled, settings.warningsEnabled);
  const automodEnabled = boolOr(current.automod_enabled, settings.automodEnabled);
  const blockedWords = settings.blockedWords !== undefined
    ? String(settings.blockedWords || '').trim().slice(0, 2000)
    : current.blocked_words;

  const antiSpam = typeof settings.antiSpam === 'boolean' ? settings.antiSpam : Boolean(current.anti_spam);
  const linkFilter = typeof settings.linkFilter === 'boolean' ? settings.linkFilter : Boolean(current.link_filter);
  const inviteFilter = typeof settings.inviteFilter === 'boolean' ? settings.inviteFilter : Boolean(current.invite_filter);

  if (guild) await validateConfiguredChannel(guild, {
    channelId: modLogChannelId, previousId: current.mod_log_channel_id, enabled,
    label: 'moderation log channel', embeds: true,
  });

  const res = await pool.query(
    `INSERT INTO moderation_settings (guild_id, enabled, warnings_enabled, automod_enabled, mod_log_channel_id, blocked_words, anti_spam, link_filter, invite_filter, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (guild_id) DO UPDATE SET
       enabled=EXCLUDED.enabled,
       warnings_enabled=EXCLUDED.warnings_enabled,
       automod_enabled=EXCLUDED.automod_enabled,
       mod_log_channel_id=EXCLUDED.mod_log_channel_id,
       blocked_words=EXCLUDED.blocked_words,
       anti_spam=EXCLUDED.anti_spam,
       link_filter=EXCLUDED.link_filter,
       invite_filter=EXCLUDED.invite_filter,
       updated_at=NOW()
     RETURNING *`,
    [guildId, enabled, warningsEnabled, automodEnabled, modLogChannelId, blockedWords, antiSpam, linkFilter, inviteFilter]
  );
  return res.rows[0] || getModerationSettings(guildId);
}

module.exports = {
  getLogSettings,
  updateLogSettings,
  getModerationSettings,
  updateModerationSettings,
};
