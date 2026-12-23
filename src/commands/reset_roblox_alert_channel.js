const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { setSystemDestination, SystemSettingsError } = require("../services/systemChannelSettings");

module.exports = {
  data: new SlashCommandBuilder().setName("reset_roblox_alert_channel").setDescription("Reset Roblox alert channel (Manage Server / Owner)."),
  async execute(interaction) {
    if (!interaction.guildId) return interaction.reply({ content: "Server only.", ephemeral: true });
    try { await setSystemDestination(interaction.guild, "roblox", null); }
    catch (err) {
      if (!(err instanceof SystemSettingsError)) throw err;
      return interaction.reply({ content: err.message, ephemeral: true });
    }
    const embed = new EmbedBuilder().setTitle("Roblox Alerts").setDescription("Roblox alert channel reset.");
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
