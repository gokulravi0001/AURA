const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder
} = require('discord.js');
const { COLORS } = require('../../../shared/constants');
const { isOwnerOrAdmin } = require('../../../shared/permissionHelper');
const guildService = require('../../../shared/guildService');
const serverTagService = require('../../modules/serverTagService');
const opTagService = require('../../modules/opTagService');

function buildStatusEmbed(guild, settings) {
  const cfg = settings?.opTag || {};
  const roles = cfg.roles || [];

  const rolesText = roles.length > 0
    ? roles.map((r, i) => `**${i + 1}.** ${r.emoji || '🏷️'} <@&${r.roleId}>`).join('\n')
    : '*No roles configured yet. Run `/optag set` to pick up to 4 roles.*';

  return new EmbedBuilder()
    .setColor(cfg.enabled ? COLORS.PRIMARY : COLORS.SECONDARY)
    .setTitle(`🏷️ OP Tag Role Selector — ${guild.name}`)
    .addFields(
      { name: 'Status', value: cfg.enabled ? '🟢 ON (Active)' : '🔴 OFF (Disabled)', inline: true },
      { name: 'Prompt Channel', value: cfg.channelId ? `<#${cfg.channelId}>` : 'DM Adopter (System Channel fallback)', inline: true },
      { name: `Configured Roles (${roles.length}/${opTagService.MAX_OPTAG_ROLES} max)`, value: rolesText, inline: false }
    )
    .setFooter({ text: 'Use /optag set to configure 1–4 roles • /optag on • /optag off' })
    .setTimestamp();
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('optag')
    .setDescription('Configure multi-role clickable selector (up to 4 roles) when members adopt the Server Tag')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub
        .setName('set')
        .setDescription('Set 1 to 4 roles (and optional emojis) for Server Tag adopters to choose from')
        .addRoleOption(opt => opt.setName('role1').setDescription('1st selectable role (Required)').setRequired(true))
        .addRoleOption(opt => opt.setName('role2').setDescription('2nd selectable role (Optional)').setRequired(false))
        .addRoleOption(opt => opt.setName('role3').setDescription('3rd selectable role (Optional)').setRequired(false))
        .addRoleOption(opt => opt.setName('role4').setDescription('4th selectable role (Optional, Max 4)').setRequired(false))
        .addStringOption(opt => opt.setName('emoji1').setDescription('Emoji for Role 1 (auto-uses role emoji if omitted)').setRequired(false))
        .addStringOption(opt => opt.setName('emoji2').setDescription('Emoji for Role 2 (auto-uses role emoji if omitted)').setRequired(false))
        .addStringOption(opt => opt.setName('emoji3').setDescription('Emoji for Role 3 (auto-uses role emoji if omitted)').setRequired(false))
        .addStringOption(opt => opt.setName('emoji4').setDescription('Emoji for Role 4 (auto-uses role emoji if omitted)').setRequired(false))
        .addChannelOption(opt =>
          opt
            .setName('channel')
            .setDescription('Channel to send the clickable role embed (optional; defaults to DM)')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName('status')
        .setDescription('View current OP Tag role selector configuration')
    )
    .addSubcommand(sub =>
      sub
        .setName('on')
        .setDescription('Enable OP Tag clickable role selector')
    )
    .addSubcommand(sub =>
      sub
        .setName('off')
        .setDescription('Disable OP Tag clickable role selector')
    )
    .addSubcommand(sub =>
      sub
        .setName('sync')
        .setDescription('Send the clickable role-choice DM to members who already have the Server Tag')
    ),
  name: 'optag',
  description: 'Configure multi-role clickable selector (max 4) for Server Tag adopters',
  aliases: ['optagset', 'tagroles'],
  module: 'server_tag_role',
  category: 'moderation',

  async execute(interaction, client, settings) {
    if (!interaction.guild) {
      return interaction.reply({ content: '❌ This command can only be used inside a server.', ephemeral: true });
    }

    if (!isOwnerOrAdmin(interaction.member || interaction.user, interaction.guild, client, settings)) {
      return interaction.reply({
        content: '🚫 Access denied. Administrator, Server Owner, or Bot Owner permissions are required.',
        ephemeral: true
      });
    }

    const sub = interaction.options.getSubcommand();
    const activeSettings = settings || await guildService.getSettings(interaction.guild.id);

    if (sub === 'status') {
      return interaction.reply({ embeds: [buildStatusEmbed(interaction.guild, activeSettings)], ephemeral: true });
    }

    if (sub === 'off') {
      const updated = await guildService.updateSettings(interaction.guild.id, {
        'opTag.enabled': false,
        'opTag.updatedBy': interaction.user.id,
        'opTag.updatedAt': new Date()
      });
      const embed = buildStatusEmbed(interaction.guild, updated)
        .setDescription('🔴 **OP Tag role selector has been turned OFF.**');
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'on') {
      if (!activeSettings?.opTag?.roles?.length) {
        return interaction.reply({
          content: '⚠️ No roles are configured yet. Run `/optag set` first to choose 1–4 roles.',
          ephemeral: true
        });
      }
      const updated = await guildService.updateSettings(interaction.guild.id, {
        'opTag.enabled': true,
        'opTag.updatedBy': interaction.user.id,
        'opTag.updatedAt': new Date()
      });
      const embed = buildStatusEmbed(interaction.guild, updated)
        .setDescription('🟢 **OP Tag role selector has been turned ON.**');
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'sync') {
      if (!activeSettings?.opTag?.enabled || !activeSettings?.opTag?.roles?.length) {
        return interaction.reply({
          content: '⚠️ OP Tag is not configured or is currently OFF. Run `/optag set` first.',
          ephemeral: true
        });
      }
      if (typeof interaction.deferReply === 'function') {
        await interaction.deferReply({ ephemeral: true });
      }
      const syncResult = await opTagService.promptExistingTagHolders(interaction.guild, activeSettings, client);
      const embed = buildStatusEmbed(interaction.guild, activeSettings)
        .setDescription(
          `📨 **Existing Tag Holders Synced!**\n` +
          `• Sent clickable role DM to **${syncResult.prompted}** member(s) who already had the tag.\n` +
          `• Skipped (already have an OP Tag role): **${syncResult.skippedAlreadyHasRole}**`
        );
      return typeof interaction.editReply === 'function' && interaction.deferred
        ? interaction.editReply({ embeds: [embed] })
        : interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'set') {
      const rawPairs = [
        { role: interaction.options.getRole('role1'), emoji: interaction.options.getString('emoji1') },
        { role: interaction.options.getRole('role2'), emoji: interaction.options.getString('emoji2') },
        { role: interaction.options.getRole('role3'), emoji: interaction.options.getString('emoji3') },
        { role: interaction.options.getRole('role4'), emoji: interaction.options.getString('emoji4') }
      ].filter(p => Boolean(p.role));

      if (rawPairs.length === 0) {
        return interaction.reply({ content: '⚠️ Please provide at least 1 role (max 4).', ephemeral: true });
      }

      // Enforce unique roles and max 4
      const seenRoleIds = new Set();
      const configuredRoles = [];

      for (let i = 0; i < rawPairs.length && configuredRoles.length < opTagService.MAX_OPTAG_ROLES; i++) {
        const { role, emoji } = rawPairs[i];
        if (seenRoleIds.has(role.id)) {
          return interaction.reply({
            content: `⚠️ All OP Tag roles must be **unique** — <@&${role.id}> was selected more than once.`,
            ephemeral: true
          });
        }

        const validation = await serverTagService.validateRoleConfiguration(interaction.guild, role.id);
        if (!validation.valid) {
          return interaction.reply({
            content: `❌ Invalid role <@&${role.id}>: ${validation.error}`,
            ephemeral: true
          });
        }

        seenRoleIds.add(role.id);
        const fullRole =
          (typeof interaction.guild.roles?.fetch === 'function'
            ? await interaction.guild.roles.fetch(role.id).catch(() => role)
            : role) || role;

        configuredRoles.push({
          roleId: fullRole.id,
          emoji: opTagService.resolveRoleEmoji(emoji, fullRole, configuredRoles.length),
          label: fullRole.name
        });
      }

      const channel = interaction.options.getChannel('channel');
      const nextChannelId = channel ? channel.id : (activeSettings?.opTag?.channelId || null);

      if (typeof interaction.deferReply === 'function') {
        await interaction.deferReply({ ephemeral: true });
      }

      const updated = await guildService.updateSettings(interaction.guild.id, {
        'modules.server_tag_role': true,
        'opTag.enabled': true,
        'opTag.channelId': nextChannelId,
        'opTag.roles': configuredRoles,
        'opTag.updatedBy': interaction.user.id,
        'opTag.updatedAt': new Date()
      });

      const promptStats = await opTagService.promptExistingTagHolders(interaction.guild, updated, client);

      const embed = buildStatusEmbed(interaction.guild, updated)
        .setDescription(
          `✅ **OP Tag configured with ${configuredRoles.length} role(s)!**\n` +
          `• Sent clickable role DM to **${promptStats.prompted}** member(s) who already have the tag.\n` +
          `• New tag adopters will also automatically receive the clickable role selector.`
        );

      return typeof interaction.editReply === 'function' && interaction.deferred
        ? interaction.editReply({ embeds: [embed] })
        : interaction.reply({ embeds: [embed], ephemeral: true });
    }
  },

  async executePrefix(message, args, client, settings) {
    if (!message.guild) return;

    if (!isOwnerOrAdmin(message.member || message.author, message.guild, client, settings)) {
      return message.reply('🚫 Administrator, Server Owner, or Bot Owner permissions are required.');
    }

    const activeSettings = settings || await guildService.getSettings(message.guild.id);
    const sub = args[0]?.toLowerCase();

    if (!sub || sub === 'status') {
      return message.reply({ embeds: [buildStatusEmbed(message.guild, activeSettings)] });
    }

    if (sub === 'off' || sub === 'disable') {
      const updated = await guildService.updateSettings(message.guild.id, {
        'opTag.enabled': false,
        'opTag.updatedBy': message.author.id,
        'opTag.updatedAt': new Date()
      });
      return message.reply({ embeds: [buildStatusEmbed(message.guild, updated).setDescription('🔴 **OP Tag turned OFF.**')] });
    }

    if (sub === 'on' || sub === 'enable') {
      if (!activeSettings?.opTag?.roles?.length) {
        return message.reply('⚠️ No roles configured yet. Use `/optag set` or `+optag set @role1 @role2 ...` (max 4).');
      }
      const updated = await guildService.updateSettings(message.guild.id, {
        'opTag.enabled': true,
        'opTag.updatedBy': message.author.id,
        'opTag.updatedAt': new Date()
      });
      return message.reply({ embeds: [buildStatusEmbed(message.guild, updated).setDescription('🟢 **OP Tag turned ON.**')] });
    }

    if (sub === 'sync') {
      if (!activeSettings?.opTag?.enabled || !activeSettings?.opTag?.roles?.length) {
        return message.reply('⚠️ OP Tag is not configured or is currently OFF. Run `/optag set` or `+optag set @role1...` first.');
      }
      const syncResult = await opTagService.promptExistingTagHolders(message.guild, activeSettings, client);
      return message.reply({
        embeds: [
          buildStatusEmbed(message.guild, activeSettings)
            .setDescription(`📨 Sent clickable role DM to **${syncResult.prompted}** member(s) who already had the server tag.`)
        ]
      });
    }

    if (sub === 'set') {
      const mentionedRoles = Array.from(message.mentions?.roles?.values?.() || []);
      if (mentionedRoles.length === 0) {
        return message.reply('⚠️ Mention 1 to 4 roles: `+optag set @Role1 @Role2 ...` (or use `/optag set` to also pick custom emojis and prompt channel).');
      }

      if (mentionedRoles.length > opTagService.MAX_OPTAG_ROLES) {
        return message.reply(`⚠️ You can configure a maximum of **${opTagService.MAX_OPTAG_ROLES}** roles.`);
      }

      const configuredRoles = [];
      const seenRoleIds = new Set();
      const restArgs = args.slice(1);

      for (let i = 0; i < mentionedRoles.length; i++) {
        const role = mentionedRoles[i];
        if (seenRoleIds.has(role.id)) {
          return message.reply(`⚠️ All OP Tag roles must be **unique** — **${role.name}** was mentioned more than once.`);
        }

        const validation = await serverTagService.validateRoleConfiguration(message.guild, role.id);
        if (!validation.valid) {
          return message.reply(`❌ Invalid role **${role.name}**: ${validation.error}`);
        }

        // Look for an optional emoji token immediately following this @role mention in args
        let explicitEmoji = null;
        const mentionIdx = restArgs.findIndex(tok => tok.includes(role.id));
        if (mentionIdx !== -1 && restArgs[mentionIdx + 1] && !restArgs[mentionIdx + 1].startsWith('<@') && !restArgs[mentionIdx + 1].startsWith('<#')) {
          explicitEmoji = restArgs[mentionIdx + 1];
        }

        seenRoleIds.add(role.id);
        configuredRoles.push({
          roleId: role.id,
          emoji: opTagService.resolveRoleEmoji(explicitEmoji, role, i),
          label: role.name
        });
      }

      const mentionedChannel = message.mentions?.channels?.first?.() || null;
      const updated = await guildService.updateSettings(message.guild.id, {
        'modules.server_tag_role': true,
        'opTag.enabled': true,
        'opTag.channelId': mentionedChannel ? mentionedChannel.id : (activeSettings?.opTag?.channelId || null),
        'opTag.roles': configuredRoles,
        'opTag.updatedBy': message.author.id,
        'opTag.updatedAt': new Date()
      });

      const promptStats = await opTagService.promptExistingTagHolders(message.guild, updated, client);

      return message.reply({
        embeds: [
          buildStatusEmbed(message.guild, updated)
            .setDescription(`✅ **OP Tag configured with ${configuredRoles.length} role(s)!** Sent clickable role DM to **${promptStats.prompted}** existing tag holder(s).`)
        ]
      });
    }

    return message.reply({ embeds: [buildStatusEmbed(message.guild, activeSettings)] });
  }
};
