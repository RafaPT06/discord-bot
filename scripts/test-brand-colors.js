const assert = require("node:assert/strict");
const { BRAND_COLORS, MEOWZ_SILVER, resolveBrandColor, colorHex } = require("../src/utils/brandColors");

assert.equal(MEOWZ_SILVER, 0xa0a0a0);
assert.equal(resolveBrandColor(), MEOWZ_SILVER);
assert.equal(resolveBrandColor(null), MEOWZ_SILVER);
assert.equal(colorHex(), "#a0a0a0");
for (const color of [0x8b5cf6, 0x7c3aed, 0x5865f2, 0x000000, 0xffffff]) {
  assert.equal(resolveBrandColor(color), color);
  assert.equal(colorHex(resolveBrandColor(color)), "#" + color.toString(16).padStart(6, "0"));
}
for (const [role, color] of Object.entries({ success: 0x39e58c, warning: 0xfbbf24, danger: 0xff5c7a })) {
  assert.equal(BRAND_COLORS[role], color);
  assert.equal(resolveBrandColor(BRAND_COLORS[role]), color);
}
console.log("Brand color regression tests passed");
