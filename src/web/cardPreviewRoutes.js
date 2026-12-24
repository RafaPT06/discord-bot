const { requireToken } = require('./apiAuth');
const { sendApiError } = require('./apiResponseSecurity');
const { createMemberEventCardBuffer, createLevelCardBuffer } = require('../utils/levelCard');
const { BRAND_COLORS } = require('../utils/brandColors');

function safeDiscordImageUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (!["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function safePreviewText(value, fallback, max = 500) {
  const text = String(value ?? fallback ?? "").trim();
  return text.slice(0, max) || String(fallback || "");
}

function safePreviewNumber(value, fallback, min = 0, max = 1_000_000_000) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safePreviewAccent(value, fallback) {
  // A missing/blank color uses the current brand, but explicit black (0)
  // and custom numeric colors must survive the defaulting step.
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return fallback;
  return safePreviewNumber(value, fallback, 0, 0xffffff);
}

function registerRoutes(app) {
  app.post('/api/previews/:kind', requireToken, async (req, res) => {
    try {
      const kind = String(req.params.kind || '').toLowerCase();
      const payload = req.body && typeof req.body === 'object' ? req.body : {};
      const displayName = safePreviewText(payload.displayName || payload.userName || payload.username, 'Rafa', 80);
      const avatarUrl = safeDiscordImageUrl(payload.avatarUrl);
      let image;

      if (kind === 'welcome' || kind === 'goodbye') {
        image = await createMemberEventCardBuffer({
          type: kind,
          username: displayName,
          displayName,
          avatarUrl,
          memberNumber: safePreviewNumber(payload.memberNumber ?? payload.memberCount, 11, 0, 10_000_000),
          guildName: safePreviewText(payload.guildName || payload.serverName, 'PERSONAL', 100),
          accentColor: safePreviewAccent(payload.accentColor, BRAND_COLORS[kind]),
          messageTemplate: safePreviewText(payload.messageTemplate || payload.message, '', 1000),
          showMember: payload.showMember !== false,
          showAvatar: payload.showAvatar !== false,
        });
      } else if (kind === 'level-up') {
        const previousLevel = safePreviewNumber(payload.previousLevel ?? payload.level, 10, 0, 1_000_000);
        const level = safePreviewNumber(payload.nextLevel, previousLevel + 1, previousLevel, 1_000_001);
        image = await createLevelCardBuffer({
          username: displayName,
          displayName,
          avatarUrl,
          level,
          previousLevel,
          currentXp: safePreviewNumber(payload.currentXp, 480, 0),
          neededXp: safePreviewNumber(payload.neededXp ?? payload.requiredXp, 999, 1),
          totalXp: safePreviewNumber(payload.totalXp, 10_720, 0),
          accentColor: safePreviewAccent(payload.accentColor, BRAND_COLORS.leveling),
          title: 'LEVEL UP!',
        });
      } else {
        return res.status(400).json({ ok: false, error: 'Unsupported preview type.' });
      }

      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.send(image);
    } catch (err) {
      return sendApiError(res, err, 'Could not render preview.');
    }
  });
}

module.exports = { registerRoutes };
