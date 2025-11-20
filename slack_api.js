import axios from "axios";
import { pool } from "./db.js";
import { refreshToken } from "./refresh.js";

async function getBotToken(team_id) {
  const [rows] = await pool.query(
    "SELECT bot_token, expires_at FROM workspace_tokens WHERE team_id=?",
    [team_id]
  );

  if (!rows.length) throw new Error("Bot not installed");

  // If expired → refresh
  if (rows[0].expires_at && new Date(rows[0].expires_at) < new Date()) {
    console.log("⏳ Token expired — refreshing...");
    await refreshToken(team_id);
    return getBotToken(team_id); // read updated token
  }

  return rows[0].bot_token;
}

async function slackApi(method, params, token) {
  const url = `https://slack.com/api/${method}`;
  const res = await axios.post(url, params, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.data.ok) throw new Error(JSON.stringify(res.data));
  return res.data;
}

async function postMessage(team_id, channel, text) {
  const token = await getBotToken(team_id);
  return slackApi("chat.postMessage", { channel, text }, token);
}

async function postEphemeral(team_id, channel, user, text) {
  const token = await getBotToken(team_id);
  return slackApi("chat.postEphemeral", { channel, user, text }, token);
}

export { postMessage, postEphemeral, getBotToken };
