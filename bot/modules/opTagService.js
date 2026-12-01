const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField
} = require('discord.js');
const { COLORS } = require('../../shared/constants');
const guildService = require('../../shared/guildService');
const logger = require('../../shared/logger');
const serverTagService = require('./serverTagService');

const DEFAULT_EMOJIS = ['🔥', '⚡', '💎', '👑'];
const MAX_OPTAG_ROLES = 4;

function resolveRoleEmoji(emojiInput, role, index = 0) {
  const trimmed = typeof emojiInput === 'string' ? emojiInput.trim() : '';
  if (trimmed) return trimmed;
  if (role?.unicodeEmoji) return role.unicodeEmoji;
  return DEFAULT_EMOJIS[index] || '🏷️';
}

function parseButtonEmoji(emoji) {
  if (!emoji || typeof emoji !== 'string') return '🏷️';
  const trimmed = emoji.trim();
  const customMatch = trimmed.match(/^<(a?):([a-zA-Z0-9_]+):(\d+)>$/);
  if (customMatch) {
    return {
      animated: Boolean(customMatch[1]),
      name: customMatch[2],
      id: customMatch[3]
    };
  }
  if (/^\d{17,20}$/.test(trimmed)) {
    return { id: trimmed };
  }
  return trimmed;
}

function createRoleButton(guildId, entry, role) {
  const label = (role?.name || entry.label || 'Tag Role').slice(0, 80);
  const btn = new ButtonBuilder()
    .setCustomId(`optag_pick:${guildId}:${entry.roleId}`)
    .setLabel(label)
    .setStyle(ButtonStyle.Secondary);

  const emoji = parseButtonEmoji(entry.emoji || '🏷️');
  try {
    btn.setEmoji(emoji);
  } catch {
    btn.setEmoji('🏷️');
  }

  return btn;
}

const opTagService = {
  MAX_OPTAG_ROLES,
  resolveRoleEmoji,

  /**
   * Build the clickable role-selection embed + buttons for a tag adopter
   */
  buildChoiceMessage(guild, member, settings, options = {}) {
    const roles = (settings?.opTag?.roles || []).slice(0, MAX_OPTAG_ROLES);
    const isDm = Boolean(options.isDm);

    const roleLines = roles.map((entry, idx) => {
      const role = guild.roles?.cache?.get(entry.roleId);
      const emoji = entry.emoji || DEFAULT_EMOJIS[idx] || '🏷️';
      const roleName = role?.name || entry.label || 'Role';
      const displayName = !isDm && role ? `<@&${role.id}>` : `**@${roleName}**`;
      return `${emoji}  ${displayName}`;
    });

    const embed = new EmbedBuilder()
      .setColor(COLORS.PRIMARY)
      .setTitle(`🏷️ Choose Your Server Tag Role — ${guild.name}`)
      .setDescription(
        `Welcome <@${member.id}>! Thanks for adopting **${guild.name}**'s server tag!\n` +
        `Click one of the buttons below to claim your role with its emoji *(only 1 role can be active at a time — choosing another replaces your current one)*:\n\n` +
        roleLines.join('\n')
      )
      .setFooter({ text: 'You can click a different button anytime to switch your OP Tag role.' })
      .setTimestamp();

    const row = new ActionRowBuilder();
    for (const entry of roles) {
      const role = guild.roles?.cache?.get(entry.roleId);
      row.addComponents(createRoleButton(guild.id, entry, role));
    }

    return {
      content: `<@${member.id}>`,
      embeds: [embed],
      components: row.components.length > 0 ? [row] : [],
      allowedMentions: { users: [member.id] }
    };
  },

  /**
   * Send the clickable role-choice embed when a member adopts the server tag
   */
  async handleTagAdopted(member, settings, client = null) {
    if (!member?.guild || !settings?.opTag?.enabled) {
      return { action: 'disabled' };
    }

    const roles = (settings.opTag.roles || []).slice(0, MAX_OPTAG_ROLES);
    if (roles.length === 0) {
      return { action: 'no_roles' };
    }

    const guild = member.guild;
    const payload = this.buildChoiceMessage(guild, member, settings);

    // 1. Prefer configured prompt channel if available
    if (settings.opTag.channelId) {
      const channel = guild.channels?.cache?.get(settings.opTag.channelId);
      if (channel && typeof channel.send === 'function') {
        await channel.send(payload);
        logger.info(`[OPTag] Sent clickable role selector in #${channel.name || channel.id} for ${member.user?.tag || member.id}`);
        return { action: 'prompted', destination: 'channel', channelId: channel.id };
      }
    }

    // 2. Otherwise try DMing the member directly (use plain @RoleName so Discord doesn't show @unknown-role in DMs)
    if (typeof member.send === 'function') {
      try {
        const dmPayload = this.buildChoiceMessage(guild, member, settings, { isDm: true });
        await member.send(dmPayload);
        logger.info(`[OPTag] Sent clickable role selector via DM to ${member.user?.tag || member.id}`);
        return { action: 'prompted', destination: 'dm' };
      } catch {
        // DMs closed, fall back to systemChannel
      }
    }

    // 3. Fallback to guild system channel
    if (guild.systemChannel && typeof guild.systemChannel.send === 'function') {
      await guild.systemChannel.send(payload);
      return { action: 'prompted', destination: 'systemChannel', channelId: guild.systemChannel.id };
    }

    return { action: 'no_destination' };
  },

  /**
   * Send clickable role-selection DMs to members who ALREADY have the server tag
   */
  async promptExistingTagHolders(guild, settings, client = null, options = {}) {
    if (!guild || !settings?.opTag?.enabled || !settings?.opTag?.roles?.length) {
      return { checked: 0, prompted: 0, skippedAlreadyHasRole: 0, failedDm: 0 };
    }

    const roles = settings.opTag.roles.slice(0, MAX_OPTAG_ROLES);
    const roleIds = new Set(roles.map(r => r.roleId));
    const targetTagGuildId = settings.serverTagRole?.serverTagId || guild.id;

    let checked = 0;
    let prompted = 0;
    let skippedAlreadyHasRole = 0;
    let failedDm = 0;

    if (typeof guild.members?.fetch === 'function' && (!guild.members.cache || guild.members.cache.size <= 1)) {
      await guild.members.fetch().catch(() => {});
    }

    const members = guild.members?.cache ? Array.from(guild.members.cache.values()) : [];
    for (const member of members) {
      if (!member || member.user?.bot) continue;
      checked++;

      const evaluation = serverTagService.evaluateMemberTagStatus(member, targetTagGuildId);
      if (evaluation.status !== 'has_tag') continue;

      const alreadyHasOpRole = Array.from(roleIds).some(id => member.roles?.cache?.has(id));
      if (alreadyHasOpRole && !options.includeAlreadyAssigned) {
        skippedAlreadyHasRole++;
        continue;
      }

      const dmPayload = this.buildChoiceMessage(guild, member, settings, { isDm: true });
      let sent = false;

      if (typeof member.send === 'function') {
        try {
          await member.send(dmPayload);
          sent = true;
          prompted++;
        } catch {
          failedDm++;
        }
      }

      if (!sent && settings.opTag.channelId) {
        const channel = guild.channels?.cache?.get(settings.opTag.channelId);
        if (channel && typeof channel.send === 'function') {
          const channelPayload = this.buildChoiceMessage(guild, member, settings, { isDm: false });
          await channel.send(channelPayload).catch(() => {});
          prompted++;
        }
      }
    }

    logger.info(`[OPTag] Prompted ${prompted} existing tag holder(s) in ${guild.name} (checked: ${checked}, skipped: ${skippedAlreadyHasRole}, dmFailed: ${failedDm})`);
    return { checked, prompted, skippedAlreadyHasRole, failedDm };
  },

  /**
   * Remove all configured OP Tag roles if a member removes or switches their server tag
   */
  async handleTagRemoved(member, settings) {
    if (!member?.guild || !settings?.opTag?.enabled || !settings?.opTag?.roles?.length) {
      return { action: 'disabled' };
    }

    const guild = member.guild;
    if (!guild.members?.me?.permissions?.has(PermissionsBitField.Flags.ManageRoles)) {
      return { action: 'skipped_permissions' };
    }

    const removedRoles = [];
    for (const entry of settings.opTag.roles) {
      if (member.roles?.cache?.has(entry.roleId)) {
        await member.roles.remove(entry.roleId, `OP Tag removed in ${guild.name}`).catch(() => {});
        removedRoles.push(entry.roleId);
      }
    }

    return { action: removedRoles.length > 0 ? 'removed' : 'unchanged', removedRoles };
  },

  /**
   * Handle a member clicking one of the OP Tag role buttons
   */
  async handleButtonPick(interaction, client) {
    const parts = interaction.customId.split(':');
    // optag_pick:<guildId>:<roleId>
    const guildId = parts[1];
    const roleId = parts[2];

    if (!guildId || !roleId) {
      return interaction.reply({ content: '❌ Invalid OP Tag button.', ephemeral: true });
    }

    const guild =
      client.guilds?.cache?.get(guildId) ||
      (typeof client.guilds?.fetch === 'function' ? await client.guilds.fetch(guildId).catch(() => null) : null);

    if (!guild) {
      return interaction.reply({ content: '❌ Could not locate the server for this OP Tag.', ephemeral: true });
    }

    const settings = await guildService.getSettings(guild.id);
    if (!settings?.opTag?.enabled || !settings?.opTag?.roles?.length) {
      return interaction.reply({ content: '⚠️ OP Tag role selection is currently disabled in this server.', ephemeral: true });
    }

    const chosenEntry = settings.opTag.roles.find(r => r.roleId === roleId);
    if (!chosenEntry) {
      return interaction.reply({ content: '⚠️ That role is no longer part of the OP Tag selection.', ephemeral: true });
    }

    const member =
      guild.members?.cache?.get(interaction.user.id) ||
      (typeof guild.members?.fetch === 'function' ? await guild.members.fetch(interaction.user.id).catch(() => null) : null);

    if (!member) {
      return interaction.reply({ content: '❌ You are no longer a member of that server.', ephemeral: true });
    }

    // Verify member wears this server's tag
    const targetTagGuildId = settings.serverTagRole?.serverTagId || guild.id;
    let evaluation = serverTagService.evaluateMemberTagStatus(member, targetTagGuildId);
    if (evaluation.status === 'unverified') {
      const fetched = await serverTagService.fetchAuthoritativePrimaryGuild(guild, member.id, client);
      if (fetched.verified) {
        evaluation = serverTagService.evaluateMemberTagStatus(member, targetTagGuildId, fetched.primaryGuild);
      }
    }

    if (evaluation.status === 'no_tag') {
      return interaction.reply({
        content: `⚠️ You must be wearing **${guild.name}**'s Server Tag to claim this role!`,
        ephemeral: true
      });
    }

    const validation = await serverTagService.validateRoleConfiguration(guild, roleId);
    if (!validation.valid) {
      return interaction.reply({ content: `❌ ${validation.error}`, ephemeral: true });
    }

    try {
      const alreadyHasChosen = Boolean(member.roles?.cache?.has(roleId));
      const replacedNames = [];

      // Enforce single active OP Tag role: remove any other OP Tag role(s) before assigning the new one
      for (const entry of settings.opTag.roles) {
        if (entry.roleId !== roleId && member.roles?.cache?.has(entry.roleId)) {
          await member.roles.remove(entry.roleId, 'Switched OP Tag role (unique role replacement)');
          const oldRole = guild.roles?.cache?.get(entry.roleId);
          replacedNames.push(oldRole?.name || entry.label || 'previous role');
        }
      }

      if (alreadyHasChosen && replacedNames.length === 0) {
        return interaction.reply({
          content: `ℹ️ You already have ${chosenEntry.emoji} **${validation.role.name}** active in **${guild.name}**!`,
          ephemeral: true
        });
      }

      if (!alreadyHasChosen) {
        await member.roles.add(roleId, `OP Tag selection (${chosenEntry.emoji})`);
      }

      const message = replacedNames.length > 0
        ? `🔄 Replaced **${replacedNames.join(', ')}** with ${chosenEntry.emoji} **${validation.role.name}** in **${guild.name}**!`
        : `✅ You chose ${chosenEntry.emoji} **${validation.role.name}** and received the role in **${guild.name}**!`;

      return interaction.reply({
        content: message,
        ephemeral: true
      });
    } catch (err) {
      logger.warn(`[OPTag] Failed assigning role ${roleId} to ${member.id}: ${err.message}`);
      return interaction.reply({
        content: `❌ Could not assign role: ${err.message}`,
        ephemeral: true
      });
    }
  }
};

module.exports = opTagService;
