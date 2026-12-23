const { baseEmbed } = require("./embeds");

function buildFeedEmbed(title, description, level = 2) {
  return baseEmbed(title, Number(level) === 1 ? "danger" : "primary").setDescription(description);
}

module.exports = { buildFeedEmbed };
