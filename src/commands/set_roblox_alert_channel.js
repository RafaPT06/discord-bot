const { SlashCommandBuilder, ChannelType, EmbedBuilder } = require("discord.js");
const { setSystemDestination, SystemSettingsError } = require("../services/systemChannelSettings");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("set_roblox_alert_channel")
    .setDescription("Set Roblox alert channel (Manage Server / Owner).")
    .addChannelOption(o => o.setName("channel").setDescription("Channel").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)),
  async execute(interaction) {
    if (!interaction.guildId) return interaction.reply({ content: "Server only.", ephemeral: true });
    const ch = interaction.options.getChannel("channel", true);
    try { await setSystemDestination(interaction.guild, "roblox", ch.id); }
    catch (err) {
      if (!(err instanceof SystemSettingsError)) throw err;
      return interaction.reply({ content: err.message, ephemeral: true });
    }
    const embed = new EmbedBuilder()
      .setTitle("Roblox Alerts")
      .setDescription(`Roblox alerts will post in ${ch}.`);
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
