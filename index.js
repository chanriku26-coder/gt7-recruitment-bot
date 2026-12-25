
require('dotenv').config();

const {
  Client,
  GatewayIntentBits,
  Events,
  REST,
  Routes,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ChannelType
} = require('discord.js');

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// ================================
// 環境変数
// ================================

const required = [
  'BOT_TOKEN',
  'CLIENT_ID',
  'GUILD_ID',
  'PANEL_CHANNEL_ID',
  'RECRUIT_CHANNEL_ID',
  'RECRUIT_ROLE_ID',
  'ADMIN_ROLE_ID',
  'FORUM_CHANNEL_ID'
];

for (const key of required) {
  if (!process.env[key]) {
    console.error(`環境変数がありません: ${key}`);
    process.exit(1);
  }
}

const {
  BOT_TOKEN,
  CLIENT_ID,
  GUILD_ID,
  PANEL_CHANNEL_ID,
  RECRUIT_CHANNEL_ID,
  RECRUIT_ROLE_ID,
  ADMIN_ROLE_ID,
  FORUM_CHANNEL_ID
} = process.env;

const rest = new REST({ version: '10' }).setToken(BOT_TOKEN);

// ================================
// スラッシュコマンド
// ================================

const commands = [
  new SlashCommandBuilder()
    .setName('panel')
    .setDescription('募集パネルを設置します')
];

// ================================
// メンテナンス
// ================================

function isMaintenance() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date());

  const hour = Number(parts.find(p => p.type === 'hour').value);
  const minute = Number(parts.find(p => p.type === 'minute').value);

  return (hour === 23 && minute >= 59) || hour < 10;
}

async function sendMaintenance(interaction) {
  await interaction.reply({
    content: '現在サーバーメンテナンス中です。\n稼働時間：10:00〜23:59',
    flags: MessageFlags.Ephemeral
  });
}

// ================================
// パネル
// ================================

function panelEmbed() {
  return new EmbedBuilder()
    .setColor(0x3498DB)
    .setTitle('ゲーム募集')
    .setDescription('下のボタンから募集を開始。');
}

function panelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('gt7_create')
      .setLabel('🎮')
      .setStyle(ButtonStyle.Primary)
  );
}

// ================================
// 募集ボタン
// ================================

function joinRow(count) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('gt7_join')
      .setLabel(`いけます！ (${count})`)
      .setStyle(ButtonStyle.Primary)
  );
}

function archiveRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('gt7_archive')
      .setLabel('📁 アーカイブ')
      .setStyle(ButtonStyle.Secondary)
  );
}

// ================================
// 募集Embed
// ================================

function recruitmentEmbed(ownerId, participants = []) {
  const embed = new EmbedBuilder()
    .setColor(0x3498DB)
    .setTitle('ゲーム募集')
    .setDescription(
      '**今からゲームできる人いる〜？**\n\n' +
      `募集者：<@${ownerId}>`
    );

  embed.addFields({
    name: `参加者 (${participants.length}人)`,
    value: participants.length
      ? participants.map(id => `<@${id}>`).join('\n')
      : 'まだいません'
  });

  return embed;
}

// ================================
// 起動・コマンド登録
// ================================

client.once(Events.ClientReady, async () => {
  console.log(`${client.user.tag} 起動しました`);

  try {
    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
      { body: commands }
    );

    console.log('コマンド登録完了');
  } catch (error) {
    console.error('コマンド登録エラー:', error);
  }
});

// ================================
// ボタン処理
// ================================

const archiving = new Set();

client.on(Events.InteractionCreate, async interaction => {
  try {
    if (!interaction.isChatInputCommand() && !interaction.isButton()) {
      return;
    }

    // ============================
    // メンテナンス
    // ============================

    if (isMaintenance()) {
      await sendMaintenance(interaction);
      return;
    }

    // ============================
    // パネル設置
    // ============================

    if (
      interaction.isChatInputCommand() &&
      interaction.commandName === 'panel'
    ) {
      await interaction.deferReply({
        flags: MessageFlags.Ephemeral
      });

      const channel = await client.channels.fetch(PANEL_CHANNEL_ID);

      if (!channel || !channel.isTextBased()) {
        throw new Error('パネルチャンネルが見つかりません');
      }

      await channel.send({
        embeds: [panelEmbed()],
        components: [panelRow()]
      });

      await interaction.deleteReply();

      console.log('パネル設置完了');
      return;
    }

    // ============================
    // 募集作成
    // ============================

    if (
      interaction.isButton() &&
      interaction.customId === 'gt7_create'
    ) {
      // 先に応答してタイムアウトを防ぐ
      await interaction.deferReply({
        flags: MessageFlags.Ephemeral
      });

      const channel = await client.channels.fetch(RECRUIT_CHANNEL_ID);

      if (!channel || !channel.isTextBased()) {
        throw new Error('募集チャンネルが見つかりません');
      }

      await channel.send({
        content: `-# <@&${RECRUIT_ROLE_ID}>`,
        embeds: [recruitmentEmbed(interaction.user.id)],
        components: [
          joinRow(0),
          archiveRow()
        ],
        allowedMentions: {
          roles: [RECRUIT_ROLE_ID],
          users: [interaction.user.id]
        }
      });

      // 完了通知は表示しない
      await interaction.deleteReply();

      return;
    }

    // ============================
    // 参加・参加解除
    // ============================

    if (
      interaction.isButton() &&
      interaction.customId === 'gt7_join'
    ) {
      const message = interaction.message;
      const embed = message.embeds[0];

      if (!embed) {
        throw new Error('募集Embedが見つかりません');
      }

      const ownerMatch = embed.description?.match(/<@!?(\d+)>/);

      if (!ownerMatch) {
        throw new Error('募集情報を取得できません');
      }

      const field = embed.fields?.find(f =>
        f.name.startsWith('参加者')
      );

      const participants = field
        ? [...field.value.matchAll(/<@!?(\d+)>/g)]
            .map(match => match[1])
        : [];

      const userId = interaction.user.id;
      const index = participants.indexOf(userId);

      if (index >= 0) {
        participants.splice(index, 1);
      } else {
        participants.push(userId);
      }

      await interaction.update({
        embeds: [
          recruitmentEmbed(ownerMatch[1], participants)
        ],
        allowedMentions: { parse: [] }
      });

      return;
    }

    // ============================
    // アーカイブ
    // ============================

    if (
      interaction.isButton() &&
      interaction.customId === 'gt7_archive'
    ) {
      const message = interaction.message;
      const embed = message.embeds[0];

      if (!embed) {
        await interaction.reply({
          content: '募集情報を取得できません。',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const ownerMatch = embed.description?.match(/<@!?(\d+)>/);

      if (!ownerMatch) {
        await interaction.reply({
          content: '募集者情報を取得できません。',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const ownerId = ownerMatch[1];

      const member = await interaction.guild.members.fetch(
        interaction.user.id
      );

      const isOwner = interaction.user.id === ownerId;
      const isAdmin = member.roles.cache.has(ADMIN_ROLE_ID);

      if (!isOwner && !isAdmin) {
        await interaction.reply({
          content: 'この募集をアーカイブできるのは、募集者本人または管理者のみです。',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (archiving.has(message.id)) {
        await interaction.reply({
          content: '現在アーカイブ処理中です。',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      archiving.add(message.id);

      await interaction.deferReply({
        flags: MessageFlags.Ephemeral
      });

      try {
        const forum = await client.channels.fetch(FORUM_CHANNEL_ID);

        if (!forum || forum.type !== ChannelType.GuildForum) {
          throw new Error('フォーラムチャンネルが見つかりません');
        }

        const field = embed.fields?.find(f =>
          f.name.startsWith('参加者')
        );

        const participants = field?.value || 'まだいません';

        const archiveEmbed = EmbedBuilder.from(embed)
          .setColor(0x95A5A6)
          .addFields({
            name: 'アーカイブ情報',
            value:
              `アーカイブ実行者：<@${interaction.user.id}>\n` +
              `募集ID：${message.id}`
          });

        await forum.threads.create({
          name: `ゲーム募集 - ${ownerId}`,
          message: {
            embeds: [archiveEmbed],
            content:
              `募集者：<@${ownerId}>\n\n` +
              `参加者：\n${participants}`,
            allowedMentions: { parse: [] }
          }
        });

        // 保存成功後に元投稿を削除
        await message.delete();

        // 完了通知を削除
        await interaction.deleteReply();

        console.log(`アーカイブ完了: ${message.id}`);

      } finally {
        archiving.delete(message.id);
      }

      return;
    }

  } catch (error) {
    console.error('処理エラー:', error);

    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: '処理中にエラーが発生しました。',
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    } else if (interaction.deferred) {
      await interaction.editReply({
        content: '処理中にエラーが発生しました。'
      }).catch(() => {});
    }
  }
});

// ================================
// ログイン
// ================================

client.login(BOT_TOKEN);
