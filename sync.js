import axios from "axios";
import { pool } from "./db.js";
import { getBotToken } from "./slack_api.js";

export async function syncChannelMembers(team_id, channel_id) {
  const botToken = await getBotToken(team_id);

  let cursor = null;
  do {
    const res = await axios.get("https://slack.com/api/conversations.members", {
      params: { channel: channel_id, cursor },
      headers: { Authorization: `Bearer ${botToken}` },
    });

    if (!res.data.ok) {
      console.error("Slack API error:", res.data);
      return;
    }

    const members = res.data.members;

    for (const user of members) {
      // 🔥 Fetch user info
      const userInfo = await axios.get("https://slack.com/api/users.info", {
        params: { user },
        headers: { Authorization: `Bearer ${botToken}` },
      });

      let displayName = null;

      if (userInfo.data.ok) {
        displayName =
          userInfo.data.user.profile.display_name ||
          userInfo.data.user.profile.real_name ||
          null;
      }

      // 🔥 Save both ID + display name
      await pool.query(
        `INSERT INTO members (slack_user_id, display_name)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE display_name = VALUES(display_name)`,
        [user, displayName]
      );
    }

    cursor = res.data.response_metadata?.next_cursor;
  } while (cursor);

  console.log(`✅ Synced members for channel ${channel_id}`);
}

export async function syncWorkspace(team_id) {
  const botToken = await getBotToken(team_id);

  const res = await axios.get("https://slack.com/api/conversations.list", {
    params: { types: "public_channel,private_channel" },
    headers: { Authorization: `Bearer ${botToken}` },
  });

  if (!res.data.ok) {
    console.error("Slack API error:", res.data);
    return;
  }

  const channels = res.data.channels;

  for (const channel of channels) {
    await syncChannelMembers(team_id, channel.id);
  }

  console.log(`🎉 Workspace sync complete for ${team_id}`);
}
