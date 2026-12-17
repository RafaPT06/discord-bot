const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadImage, createCanvas } = require("canvas");
const cards = [
  ["achievement", "achievementCard", "createAchievementCardBuffer", 520],
  ["achievements", "achievementsListCard", "createAchievementsListCardBuffer", 650],
  ["leaderboard", "leaderboardCard", "createLeaderboardCardBuffer", 900],
  ["level", "levelCard", "createLevelCardBuffer", 420],
  ["level-up", "levelCard", "createLevelCardBuffer", 420],
  ["profile", "profileCard", "createProfileCardBuffer", 650],
  ["stats", "statsCard", "createStatsCardBuffer", 650],
  ["welcome", "memberEventCard", "createMemberEventCardBuffer", 560],
  ["goodbye", "memberEventCard", "createMemberEventCardBuffer", 560],
];
const variants = [["silver", undefined], ["purple", 0x8b5cf6], ["blue", 0x5865f2], ["black", 0]];
const { normalizeText, measurePixelText, fitPixelText } = require("../src/utils/cards/pixelText");
const longName = "Professional Meower 🐈 🐈 🐈 🐈 🐈";
assert.equal(normalizeText(longName), "PROFESSIONAL MEOWER");
assert.ok(measurePixelText(longName, fitPixelText(longName, 260, 4, 3)) <= 260.000001);
const { measurePixelEmojiText, fitPixelEmojiText, layoutPixelEmojiText } = require("../src/utils/cards/unicodeText");
for (const name of [longName, "🐈".repeat(32), "A".repeat(80), "Casey ❤️"]) {
  for (const width of [100, 260, 430, 720]) {
    assert.ok(measurePixelEmojiText(name, fitPixelEmojiText(name, width, 6, 4)) <= width + 0.000001);
  }
}
for (const name of [longName, "🐈".repeat(32), "A".repeat(80), "👩‍💻".repeat(32)]) {
  const layout = layoutPixelEmojiText(name, 100, 6, 4, 2);
  assert.equal(layout.size, 4);
  assert.equal(layout.lines.length, 2);
  assert.ok(layout.lines.every(line => measurePixelEmojiText(line, layout.size) <= 100));
  assert.ok(layout.lines[1].endsWith("..."));
}
assert.deepEqual(layoutPixelEmojiText("Casey ❤️", 720, 6, 4, 2), { size: 6, lines: ["Casey ❤️"] });
const sample = { username: "preview", displayName: longName, guildName: "Meowz", rank: 2, level: 12, previousLevel: 11, currentXp: 350, neededXp: 500, totalXp: 4500, memberNumber: 42, achievementName: "First Steps", description: "Earn your first level", achievements: [{ name: "First Steps", description: "Earn your first level" }], entries: [{ displayName: longName, level: 12, totalXp: 4500 }], messages: 200, commandsUsed: 30, levelsGained: 12, xpToday: 100, xpWeek: 700, achievementsUnlocked: 1, achievementsTotal: 10, prestige: 0 };
async function main() {
  const fixture = createCanvas(96, 96);
  const fixtureCtx = fixture.getContext("2d");
  fixtureCtx.fillStyle = "#3498db";
  fixtureCtx.fillRect(0, 0, 96, 96);
  fixtureCtx.fillStyle = "#ffffff";
  fixtureCtx.fillRect(24, 24, 48, 48);
  const avatarUrl = fixture.toDataURL();
  const dir = path.resolve("card-previews");
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, moduleName, exportName, height] of cards) {
    const render = require("../src/utils/cards/" + moduleName)[exportName];
    const buffers = [];
    for (const [variant, accentColor] of variants) {
      const buffer = await render({ ...sample, avatarUrl: variant === "blue" ? avatarUrl : undefined, type: name, title: name === "level-up" ? "Level up!" : undefined, accentColor });
      const image = await loadImage(buffer);
      assert.equal(image.width, 1200, name);
      assert.equal(image.height, height, name);
      assert.ok(buffers.every(previous => !previous.equals(buffer)), name + " ignored accent " + variant);
      buffers.push(buffer);
      fs.writeFileSync(path.join(dir, name + "-" + variant + ".png"), buffer);
    }
  }
  // Check pixels, not just distinct buffers: the entire default card should
  // be monochrome when no custom avatar/background or emoji is provided.
  for (const [name, moduleName, exportName] of cards.filter(([name]) => ["welcome", "goodbye", "level-up"].includes(name))) {
    const render = require("../src/utils/cards/" + moduleName)[exportName];
    const buffer = await render({
      ...sample, displayName: "Rafa", type: name,
      title: name === "level-up" ? "Level up!" : undefined,
    });
    const image = await loadImage(buffer);
    const surface = createCanvas(image.width, image.height);
    const context = surface.getContext("2d");
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      assert.ok(Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) -
        Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) <= 1,
      name + " default card contains a chromatic pixel");
    }
  }
  for (const [variant] of variants) {
    assert.ok(!fs.readFileSync(path.join(dir, `level-${variant}.png`)).equals(fs.readFileSync(path.join(dir, `level-up-${variant}.png`))), "level-up must differ from rank");
  }
  assert.ok(measurePixelEmojiText("🐈 🐈", 1) < 20, "spaces must not become UNKNOWN");
  console.log("Generated 36 distinct card previews");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
