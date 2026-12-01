const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const guildService = require('../../../shared/guildService');
const auditService = require('../../../shared/auditService');
const { isBotOwner } = require('../../../shared/permissionHelper');
const { COLORS } = require('../../../shared/constants');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('online')
    .setDescription('Bring AURA back online in this server (Bot Owner only)'),
  name: 'online',
  description: 'Bring AURA back online in this server (Bot Owner only)',
  aliases: ['botonline', 'wake'],
  category: 'general',

  async execute(interaction, client, settings) {
    if (!isBotOwner(interaction.user.id, client)) {
      return interaction.reply({
        content: '🚫 Access denied. Only the **Bot Owner** can use `/online`.',
        ephemeral: true
      });
    }

    if (!interaction.guildId || !interaction.guild) {
      return interaction.reply({
        content: '❌ This command can only be used inside a server.',
        ephemeral: true
      });
    }

    const currentSettings = settings || await guildService.getSettings(interaction.guildId);
    if (!currentSettings?.botOffline) {
      return interaction.reply({
        content: `🟢 AURA is already **online** in **${interaction.guild.name}**.`,
        ephemeral: true
      });
    }

    await guildService.updateSettings(interaction.guildId, {
      botOffline: false,
      botOfflineBy: null,
      botOfflineAt: null
    });

    await auditService.recordAction({
      guildId: interaction.guildId,
      action: 'SERVER_BOT_ONLINE',
      executorId: interaction.user.id,
      executorName: interaction.user.username,
      details: { guildName: interaction.guild.name }
    }).catch(() => {});

    const embed = new EmbedBuilder()
      .setColor(COLORS.SUCCESS)
      .setTitle('🟢 Server Online Mode Restored')
      .setDescription(
        `AURA is now back **online** in **${interaction.guild.name}**.\n\n` +
        `• All commands, automations, and event listeners have been restored in this server.`
      )
      .setFooter({ text: `Restored by ${interaction.user.tag || interaction.user.username} • Per-Server Control` })
      .setTimestamp();

    return interaction.reply({ embeds: [embed], ephemeral: true });
  },

  async executePrefix(message, args, client, settings) {
    if (!isBotOwner(message.author.id, client)) {
      return message.reply('🚫 Access denied. Only the **Bot Owner** can use `+online`.');
    }

    if (!message.guild) {
      return message.reply('❌ This command can only be used inside a server.');
    }

    const currentSettings = settings || await guildService.getSettings(message.guild.id);
    if (!currentSettings?.botOffline) {
      return message.reply(`🟢 AURA is already **online** in **${message.guild.name}**.`);
    }

    await guildService.updateSettings(message.guild.id, {
      botOffline: false,
      botOfflineBy: null,
      botOfflineAt: null
    });

    await auditService.recordAction({
      guildId: message.guild.id,
      action: 'SERVER_BOT_ONLINE',
      executorId: message.author.id,
      executorName: message.author.username,
      details: { guildName: message.guild.name }
    }).catch(() => {});

    const embed = new EmbedBuilder()
      .setColor(COLORS.SUCCESS)
      .setTitle('🟢 Server Online Mode Restored')
      .setDescription(
        `AURA is now back **online** in **${message.guild.name}**.\n\n` +
        `• All commands, automations, and event listeners have been restored in this server.`
      )
      .setFooter({ text: `Restored by ${message.author.tag || message.author.username} • Per-Server Control` })
      .setTimestamp();

    return message.reply({ embeds: [embed] });
  }
};
