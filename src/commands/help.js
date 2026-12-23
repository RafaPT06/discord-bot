const { SlashCommandBuilder, InteractionContextType } = require("discord.js");
const { buildHelpPayload, buildPrefixHelpPayload } = require("../utils/helpPages");

module.exports = {
  // Leave the registered slash command definition unchanged.
  data: new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show commands you can use.")
    .setContexts(
      InteractionContextType.Guild,
      InteractionContextType.BotDM,
      InteractionContextType.PrivateChannel
    ),
  async execute(interaction, client = interaction.client) {
    // Prefix replies are ordinary channel messages. Never include a private
    // command catalog or owner tools in them.
    if (!interaction.isChatInputCommand()) {
      return interaction.reply(await buildPrefixHelpPayload(interaction));
    }
    await interaction.deferReply({ ephemeral: true });
    return interaction.editReply(await buildHelpPayload(interaction, client));
  },
};
