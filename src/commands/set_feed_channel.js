const { SlashCommandBuilder, ChannelType, PermissionFlagsBits } = require("discord.js");
const { setSystemDestination, SystemSettingsError } = require("../services/systemChannelSettings");
const { successEmbed } = require("../utils/embeds");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("set_feed_channel")
    .setDescription("Set the bot feed channel (Level 1-3).")
    .addChannelOption(o =>
      o.setName("channel")
        .setDescription("Target channel")
        .setRequired(true)
        .addChannelTypes(ChannelType.GuildText)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    const ch = interaction.options.getChannel("channel", true);
    try { await setSystemDestination(interaction.guild, "feed", ch.id); }
    catch (err) {
      if (!(err instanceof SystemSettingsError)) throw err;
      return interaction.reply({ content: err.message, ephemeral: true });
    }

    const embed = successEmbed("Feed Channel", `Feed events will be posted in ${ch}.`);
    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
