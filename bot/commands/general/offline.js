const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const guildService = require('../../../shared/guildService');
const auditService = require('../../../shared/auditService');
const { isBotOwner } = require('../../../shared/permissionHelper');
const { COLORS } = require('../../../shared/constants');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('offline')
    .setDescription('Set AURA offline in this server only (Bot Owner only)'),
  name: 'offline',
  description: 'Set AURA offline in this server only (Bot Owner only)',
  aliases: ['botoffline', 'sleep'],
  category: 'general',

  async execute(interaction, client, settings) {
    if (!isBotOwner(interaction.user.id, client)) {
      return interaction.reply({
        content: '🚫 Access denied. Only the **Bot Owner** can use `/offline`.',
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
    if (currentSettings?.botOffline) {
      return interaction.reply({
        content: `🔴 AURA is already **offline** in **${interaction.guild.name}**. Use \`/online\` to bring it back online.`,
        ephemeral: true
      });
    }

    await guildService.updateSettings(interaction.guildId, {
      botOffline: true,
      botOfflineBy: interaction.user.id,
      botOfflineAt: new Date()
    });

    await auditService.recordAction({
      guildId: interaction.guildId,
      action: 'SERVER_BOT_OFFLINE',
      executorId: interaction.user.id,
      executorName: interaction.user.username,
      details: { guildName: interaction.guild.name }
    }).catch(() => {});

    const embed = new EmbedBuilder()
      .setColor(COLORS.ERROR)
      .setTitle('🔴 Server Offline Mode Enabled')
      .setDescription(
        `AURA is now **offline** in **${interaction.guild.name}**.\n\n` +
        `• All commands, automations, and event listeners are paused in **this server only**.\n` +
        `• AURA remains **online** and fully operational in all other servers.\n\n` +
        `Use \`/online\` or \`+online\` anytime to bring AURA back online here.`
      )
      .setFooter({ text: `Set offline by ${interaction.user.tag || interaction.user.username} • Per-Server Control` })
      .setTimestamp();

    return interaction.reply({ embeds: [embed], ephemeral: true });
  },

  async executePrefix(message, args, client, settings) {
    if (!isBotOwner(message.author.id, client)) {
      return message.reply('🚫 Access denied. Only the **Bot Owner** can use `+offline`.');
    }

    if (!message.guild) {
      return message.reply('❌ This command can only be used inside a server.');
    }

    const currentSettings = settings || await guildService.getSettings(message.guild.id);
    if (currentSettings?.botOffline) {
      return message.reply(`🔴 AURA is already **offline** in **${message.guild.name}**. Use \`+online\` to bring it back online.`);
    }

    await guildService.updateSettings(message.guild.id, {
      botOffline: true,
      botOfflineBy: message.author.id,
      botOfflineAt: new Date()
    });

    await auditService.recordAction({
      guildId: message.guild.id,
      action: 'SERVER_BOT_OFFLINE',
      executorId: message.author.id,
      executorName: message.author.username,
      details: { guildName: message.guild.name }
    }).catch(() => {});

    const embed = new EmbedBuilder()
      .setColor(COLORS.ERROR)
      .setTitle('🔴 Server Offline Mode Enabled')
      .setDescription(
        `AURA is now **offline** in **${message.guild.name}**.\n\n` +
        `• All commands, automations, and event listeners are paused in **this server only**.\n` +
        `• AURA remains **online** and fully operational in all other servers.\n\n` +
        `Use \`/online\` or \`+online\` anytime to bring AURA back online here.`
      )
      .setFooter({ text: `Set offline by ${message.author.tag || message.author.username} • Per-Server Control` })
      .setTimestamp();

    return message.reply({ embeds: [embed] });
  }
};
