const { SlashCommandBuilder, ChannelType, EmbedBuilder } = require("discord.js");
const { canManageSettings } = require("../utils/perms");
const { setSystemDestination, SystemSettingsError } = require("../services/systemChannelSettings");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("set_deploy_channel")
    .setDescription("Set deploy updates channel (Manage Server / Owner).")
    .addChannelOption(o => o.setName("channel").setDescription("Channel").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)),
  async execute(interaction) {
    if (!interaction.guildId) return interaction.reply({ content: " Server only.", ephemeral: true });
    if (!canManageSettings(interaction)) return interaction.reply({ content: " Requires **Manage Server** (or Owner).", ephemeral: true });

    const ch = interaction.options.getChannel("channel", true);
    try { await setSystemDestination(interaction.guild, "deploy", ch.id); }
    catch (err) {
      if (!(err instanceof SystemSettingsError)) throw err;
      return interaction.reply({ content: err.message, ephemeral: true });
    }
    const embed = new EmbedBuilder()
      .setTitle("Deploy Updates")
      .setDescription(`Deploy updates will post in ${ch}.`);
    return interaction.reply({ embeds: [embed], ephemeral: true });
  }
};
