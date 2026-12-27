const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const { COLORS } = require('../../../shared/constants');

function getDashboardUrl() {
  const envUrl = process.env.DASHBOARD_URL?.trim();
  const url = (envUrl && !envUrl.includes('vercel.app'))
    ? envUrl
    : 'https://aura-bot.netlify.app';
  return url.replace(/\/+$/, '');
}

function buildDashboardPayload(client) {
  const dashboardUrl = getDashboardUrl();

  const embed = new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setTitle('⚡ AURA Web Dashboard')
    .setURL(dashboardUrl)
    .setDescription(
      `Manage your server settings, modules, leveling, tickets, birthdays, moderation, and more directly from the **AURA Dashboard**!\n\n` +
      `🔗 **Website:** ${dashboardUrl}`
    )
    .setFooter({ text: 'AURA Multipurpose Bot • Web Control Panel' })
    .setTimestamp();

  if (client?.user) {
    embed.setThumbnail(client.user.displayAvatarURL({ size: 256 }));
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Open AURA Dashboard')
      .setURL(dashboardUrl)
      .setStyle(ButtonStyle.Link)
      .setEmoji('🌐')
  );

  return { embeds: [embed], components: [row] };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('aura')
    .setDescription('Get the official AURA web dashboard link'),
  name: 'aura',
  description: 'Get the official AURA web dashboard link',
  aliases: ['dashboard', 'dash', 'web', 'website', 'panel'],
  module: null,

  async execute(interaction, client) {
    const payload = buildDashboardPayload(client);
    return interaction.reply(payload);
  },

  async executePrefix(message, args, client) {
    const payload = buildDashboardPayload(client);
    return message.reply(payload);
  },

  getDashboardUrl,
  buildDashboardPayload
};
