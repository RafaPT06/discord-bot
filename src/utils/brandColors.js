const MEOWZ_SILVER = 0xa0a0a0;

const CARD_THEME = Object.freeze({ background: '#080808', panel: '#121212', surface: '#1c1c1c', border: '#303030', text: '#f2f2f2' });
const BRAND_COLORS = Object.freeze({
  primary: MEOWZ_SILVER,
  primaryDeep: MEOWZ_SILVER,
  primaryLight: MEOWZ_SILVER,
  welcome: MEOWZ_SILVER,
  goodbye: MEOWZ_SILVER,
  leveling: MEOWZ_SILVER,
  info: MEOWZ_SILVER,
  success: 0x39e58c,
  warning: 0xfbbf24,
  danger: 0xff5c7a,
  message: MEOWZ_SILVER,
  member: MEOWZ_SILVER,
  moderation: MEOWZ_SILVER,
  voice: MEOWZ_SILVER,
  deploy: MEOWZ_SILVER,
  restart: MEOWZ_SILVER,
  backup: MEOWZ_SILVER,
  achievement: MEOWZ_SILVER,
});

function clampColor(value) {
  return Math.max(0, Math.min(0xffffff, Math.trunc(Number(value) || 0)));
}

function resolveBrandColor(value) {
  if (typeof value === 'number' && [0x8b5cf6, 0x7c3aed, 0x5865f2].includes(value)) return MEOWZ_SILVER;
  return value ?? MEOWZ_SILVER;
}

function colorHex(value = MEOWZ_SILVER) {
  return `#${clampColor(value).toString(16).padStart(6, "0")}`;
}

module.exports = { MEOWZ_PURPLE: MEOWZ_SILVER, MEOWZ_SILVER, CARD_THEME, BRAND_COLORS, resolveBrandColor, colorHex };
