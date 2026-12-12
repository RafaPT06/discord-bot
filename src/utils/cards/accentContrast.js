function readableAccent(hex) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const luminance = values => values.reduce((sum, v, i) => {
    const s = v / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  }, 0);
  const target = 4.5 * (luminance([32, 32, 32]) + 0.05) - 0.05;
  for (let t = 0; t <= 100; t++) {
    const mixed = rgb.map(v => Math.round(v + (255 - v) * t / 100));
    if (luminance(mixed) >= target) return "#" + mixed.map(v => v.toString(16).padStart(2, "0")).join("");
  }
  return "#ffffff";
}
module.exports = { readableAccent };
