const {
  SlashCommandBuilder,
  PermissionsBitField,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const { COLORS } = require('../../../shared/constants');
const { isOwnerOrAdmin } = require('../../../shared/permissionHelper');
const autofixService = require('../../../shared/autofixService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('autofix')
    .setDescription('Self-healing engine: fixes broken commands, missing permissions, and database sync')
    .addStringOption(opt =>
      opt.setName('scope')
        .setDescription('Target specific system component to repair')
        .setRequired(false)
        .addChoices(
          { name: 'All Systems (Recommended)', value: 'all' },
          { name: 'Slash Commands Sync', value: 'slash' },
          { name: 'Remove Duplicate Commands', value: 'duplicates' },
          { name: 'Database & Channel Pointers', value: 'database' },
          { name: 'Voice Lounges & Statuses', value: 'voice' }
        )
    ),
  name: 'autofix',
  description: 'Self-healing engine: fixes broken commands, missing permissions, and database sync',
  aliases: ['fix', 'repair', 'selfheal', 'syncbot', 'fixbot'],
  category: 'general',

  async execute(interaction, client, settings) {
    if (!isOwnerOrAdmin(interaction.member || interaction.user, interaction.guild, client, settings)) {
      return interaction.reply({
        content: '🚫 The `/autofix` command requires **Administrator**, **Server Owner**, or **Trusted Member** permissions.',
        ephemeral: true
      });
    }

    await interaction.deferReply();
    const scope = interaction.options.getString('scope') || 'all';

    try {
      const result = await autofixService.runAutoFix({
        guild: interaction.guild,
        client,
        initiator: interaction.user.tag,
        scope
      });

      return interaction.editReply({ embeds: [result.embed] });
    } catch (err) {
      return interaction.editReply({
        content: `❌ Auto-Fix encountered an unexpected issue: ${err.message}`
      });
    }
  },

  async executePrefix(message, args, client, settings) {
    if (!isOwnerOrAdmin(message.member || message.author, message.guild, client, settings)) {
      return message.reply('🚫 The `+autofix` command requires **Administrator**, **Server Owner**, or **Trusted Member** permissions.');
    }

    const scope = args[0]?.toLowerCase() || 'all';
    const statusMsg = await message.reply('🔧 **Initializing AURA Self-Healing Engine...**\n*Diagnosing commands, checking permissions, repairing channel pointers, and flushing caches...*');

    try {
      const result = await autofixService.runAutoFix({
        guild: message.guild,
        client,
        initiator: message.author.tag,
        scope
      });

      return statusMsg.edit({ content: null, embeds: [result.embed] });
    } catch (err) {
      return statusMsg.edit({
        content: `❌ Auto-Fix encountered an unexpected issue: ${err.message}`
      });
    }
  }
};
