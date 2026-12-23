const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { setSystemDestination, SystemSettingsError } = require("../services/systemChannelSettings");
const { successEmbed } = require("../utils/embeds");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("reset_feed_channel")
    .setDescription("Reset the bot feed channel.")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  async execute(interaction) {
    try { await setSystemDestination(interaction.guild, "feed", null); }
    catch (err) {
      if (!(err instanceof SystemSettingsError)) throw err;
      return interaction.reply({ content: err.message, ephemeral: true });
    }
    const embed = successEmbed("Feed Channel", "Feed channel reset.");
    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
