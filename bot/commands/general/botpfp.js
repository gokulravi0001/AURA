const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const guildService = require('../../../shared/guildService');
const auditService = require('../../../shared/auditService');
const { isOwnerOrAdmin } = require('../../../shared/permissionHelper');
const { COLORS } = require('../../../shared/constants');

function isValidImageUrl(value) {
  if (!value || typeof value !== 'string') return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function applyGuildAvatar(guild, avatarValue, reason) {
  if (!guild?.members?.editMe) {
    throw new Error('Guild member edit API is unavailable in this environment.');
  }
  return guild.members.editMe({
    avatar: avatarValue,
    reason
  });
}

function buildStatusEmbed(guild, client, settings) {
  const me = guild.members?.me;
  const currentAvatar =
    (typeof me?.displayAvatarURL === 'function' ? me.displayAvatarURL({ size: 256 }) : null) ||
    settings?.botAvatarUrl ||
    (typeof client?.user?.displayAvatarURL === 'function' ? client.user.displayAvatarURL({ size: 256 }) : null);

  const isCustom = Boolean(settings?.botAvatarUrl || me?.avatar);

  const embed = new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setTitle('🖼️ Server Bot PFP / Logo')
    .setDescription(
      isCustom
        ? `AURA is currently using a **custom server-specific logo** in **${guild.name}**.`
        : `AURA is currently using its **default global logo** in **${guild.name}**.`
    )
    .addFields(
      { name: 'Mode', value: isCustom ? '✨ Custom Server PFP' : '🌐 Default Global PFP', inline: true },
      { name: 'Usage', value: '`/botpfp set` or `+setpfp <url|attachment>`\n`/botpfp reset` or `+setpfp reset`', inline: true }
    )
    .setTimestamp();

  if (currentAvatar) {
    embed.setThumbnail(currentAvatar);
  }

  return embed;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('botpfp')
    .setDescription('Change AURA\'s profile picture (logo) for this specific server only')
    .addSubcommand(sub =>
      sub
        .setName('set')
        .setDescription('Set a custom PFP / logo for AURA in this server')
        .addAttachmentOption(opt =>
          opt
            .setName('image')
            .setDescription('Upload an image file (PNG, JPG, WEBP, GIF)')
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName('url')
            .setDescription('Or paste a direct image URL (https://...)')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName('reset')
        .setDescription('Reset AURA\'s PFP in this server back to the default global logo')
    )
    .addSubcommand(sub =>
      sub
        .setName('status')
        .setDescription('View AURA\'s current PFP / logo in this server')
    ),
  name: 'botpfp',
  description: 'Change AURA\'s profile picture (logo) for this specific server only',
  aliases: ['setpfp', 'pfp', 'setlogo', 'botlogo'],
  category: 'general',

  async execute(interaction, client, settings) {
    if (!isOwnerOrAdmin(interaction.member || interaction.user, interaction.guild, client, settings)) {
      return interaction.reply({
        content: '🚫 Access denied. You need **Administrator**, **Server Owner**, or **Bot Owner** permissions to change AURA\'s server PFP.',
        ephemeral: true
      });
    }

    if (!interaction.guildId || !interaction.guild) {
      return interaction.reply({
        content: '❌ This command can only be used inside a server.',
        ephemeral: true
      });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'status') {
      const currentSettings = settings || await guildService.getSettings(interaction.guildId);
      const embed = buildStatusEmbed(interaction.guild, client, currentSettings);
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'reset') {
      await interaction.deferReply({ ephemeral: true });
      try {
        await applyGuildAvatar(
          interaction.guild,
          null,
          `Server bot PFP reset by ${interaction.user.tag || interaction.user.username}`
        );

        await guildService.updateSettings(interaction.guildId, {
          botAvatarUrl: null,
          botAvatarUpdatedBy: interaction.user.id,
          botAvatarUpdatedAt: new Date()
        });

        await auditService.recordAction({
          guildId: interaction.guildId,
          action: 'SERVER_BOT_PFP_RESET',
          executorId: interaction.user.id,
          executorName: interaction.user.username
        }).catch(() => {});

        const embed = new EmbedBuilder()
          .setColor(COLORS.SUCCESS)
          .setTitle('🌐 Server Bot PFP Reset')
          .setDescription(`AURA's profile picture in **${interaction.guild.name}** has been reset to the default global logo.`)
          .setTimestamp();

        const defaultAvatar = typeof client?.user?.displayAvatarURL === 'function'
          ? client.user.displayAvatarURL({ size: 256 })
          : null;
        if (defaultAvatar) embed.setThumbnail(defaultAvatar);

        return interaction.editReply({ embeds: [embed] });
      } catch (err) {
        return interaction.editReply({
          content: `❌ Failed to reset server PFP: ${err.message}`
        });
      }
    }

    if (sub === 'set') {
      const attachment = interaction.options.getAttachment('image');
      const urlInput = interaction.options.getString('url');
      const targetUrl = attachment?.url || urlInput?.trim();

      if (!targetUrl) {
        return interaction.reply({
          content: '❌ Please attach an **image** or provide a direct **image URL** (`https://...`).',
          ephemeral: true
        });
      }

      if (attachment?.contentType && !attachment.contentType.startsWith('image/')) {
        return interaction.reply({
          content: '❌ The uploaded attachment must be an image file (PNG, JPG, WEBP, or GIF).',
          ephemeral: true
        });
      }

      if (!isValidImageUrl(targetUrl)) {
        return interaction.reply({
          content: '❌ Please provide a valid `http://` or `https://` image URL.',
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      try {
        const updatedMember = await applyGuildAvatar(
          interaction.guild,
          targetUrl,
          `Server bot PFP updated by ${interaction.user.tag || interaction.user.username}`
        );

        const appliedAvatarUrl =
          (typeof updatedMember?.displayAvatarURL === 'function'
            ? updatedMember.displayAvatarURL({ size: 256 })
            : null) || targetUrl;

        await guildService.updateSettings(interaction.guildId, {
          botAvatarUrl: appliedAvatarUrl,
          botAvatarUpdatedBy: interaction.user.id,
          botAvatarUpdatedAt: new Date()
        });

        await auditService.recordAction({
          guildId: interaction.guildId,
          action: 'SERVER_BOT_PFP_UPDATED',
          executorId: interaction.user.id,
          executorName: interaction.user.username,
          details: { avatarUrl: appliedAvatarUrl }
        }).catch(() => {});

        const embed = new EmbedBuilder()
          .setColor(COLORS.SUCCESS)
          .setTitle('🖼️ Server Bot PFP Updated!')
          .setDescription(
            `AURA's profile picture has been updated for **${interaction.guild.name}** only.\n` +
            `Other servers will continue to see their own or default AURA logo.\n\n` +
            `Use \`/botpfp reset\` anytime to restore the default logo.`
          )
          .setThumbnail(appliedAvatarUrl)
          .setFooter({ text: `Updated by ${interaction.user.tag || interaction.user.username}` })
          .setTimestamp();

        return interaction.editReply({ embeds: [embed] });
      } catch (err) {
        return interaction.editReply({
          content: `❌ Failed to update server PFP: ${err.message}\n*Tip: Make sure the URL points directly to a valid PNG/JPG/WEBP/GIF image under 10 MB, and wait a moment if Discord rate-limits avatar changes.*`
        });
      }
    }
  },

  async executePrefix(message, args, client, settings) {
    if (!isOwnerOrAdmin(message.member || message.author, message.guild, client, settings)) {
      return message.reply('🚫 Access denied. You need **Administrator**, **Server Owner**, or **Bot Owner** permissions to change AURA\'s server PFP.');
    }

    if (!message.guild) {
      return message.reply('❌ This command can only be used inside a server.');
    }

    const firstArg = args[0]?.trim();
    const lowerArg = firstArg?.toLowerCase();
    const attachment = message.attachments?.first ? message.attachments.first() : null;

    if (!firstArg && !attachment) {
      const currentSettings = settings || await guildService.getSettings(message.guild.id);
      const embed = buildStatusEmbed(message.guild, client, currentSettings);
      return message.reply({ embeds: [embed] });
    }

    if (lowerArg === 'status') {
      const currentSettings = settings || await guildService.getSettings(message.guild.id);
      const embed = buildStatusEmbed(message.guild, client, currentSettings);
      return message.reply({ embeds: [embed] });
    }

    if (lowerArg === 'reset' || lowerArg === 'default' || lowerArg === 'clear') {
      try {
        await applyGuildAvatar(
          message.guild,
          null,
          `Server bot PFP reset by ${message.author.tag || message.author.username}`
        );

        await guildService.updateSettings(message.guild.id, {
          botAvatarUrl: null,
          botAvatarUpdatedBy: message.author.id,
          botAvatarUpdatedAt: new Date()
        });

        await auditService.recordAction({
          guildId: message.guild.id,
          action: 'SERVER_BOT_PFP_RESET',
          executorId: message.author.id,
          executorName: message.author.username
        }).catch(() => {});

        const embed = new EmbedBuilder()
          .setColor(COLORS.SUCCESS)
          .setTitle('🌐 Server Bot PFP Reset')
          .setDescription(`AURA's profile picture in **${message.guild.name}** has been reset to the default global logo.`)
          .setTimestamp();

        return message.reply({ embeds: [embed] });
      } catch (err) {
        return message.reply(`❌ Failed to reset server PFP: ${err.message}`);
      }
    }

    const urlCandidate = lowerArg === 'set' ? args[1]?.trim() : firstArg;
    const targetUrl = attachment?.url || urlCandidate;

    if (!targetUrl || !isValidImageUrl(targetUrl)) {
      return message.reply('❌ Please attach an image or provide a valid image URL (`+setpfp https://...`) or use `+setpfp reset`.');
    }

    try {
      const updatedMember = await applyGuildAvatar(
        message.guild,
        targetUrl,
        `Server bot PFP updated by ${message.author.tag || message.author.username}`
      );

      const appliedAvatarUrl =
        (typeof updatedMember?.displayAvatarURL === 'function'
          ? updatedMember.displayAvatarURL({ size: 256 })
          : null) || targetUrl;

      await guildService.updateSettings(message.guild.id, {
        botAvatarUrl: appliedAvatarUrl,
        botAvatarUpdatedBy: message.author.id,
        botAvatarUpdatedAt: new Date()
      });

      await auditService.recordAction({
        guildId: message.guild.id,
        action: 'SERVER_BOT_PFP_UPDATED',
        executorId: message.author.id,
        executorName: message.author.username,
        details: { avatarUrl: appliedAvatarUrl }
      }).catch(() => {});

      const embed = new EmbedBuilder()
        .setColor(COLORS.SUCCESS)
        .setTitle('🖼️ Server Bot PFP Updated!')
        .setDescription(
          `AURA's profile picture has been updated for **${message.guild.name}** only.\n` +
          `Use \`+setpfp reset\` anytime to restore the default logo.`
        )
        .setThumbnail(appliedAvatarUrl)
        .setTimestamp();

      return message.reply({ embeds: [embed] });
    } catch (err) {
      return message.reply(`❌ Failed to update server PFP: ${err.message}`);
    }
  }
};
