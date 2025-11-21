import axios from "axios";
import { pool } from "./db.js";

export async function refreshToken(team_id) {
  const [rows] = await pool.query(
    "SELECT refresh_token FROM workspace_tokens WHERE team_id=?",
    [team_id]
  );

  if (!rows.length) throw new Error("No refresh token saved!");

  const refreshToken = rows[0].refresh_token;

  const res = await axios.post("https://slack.com/api/oauth.v2.access", null, {
    params: {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: process.env.SLACK_CLIENT_ID,
      client_secret: process.env.SLACK_CLIENT_SECRET,
    },
  });

  if (!res.data.ok) throw new Error("Refresh failed!");

  await pool.query(
    `UPDATE workspace_tokens
     SET bot_token=?, refresh_token=?, expires_at=?
     WHERE team_id=?`,
    [
      res.data.access_token,
      res.data.refresh_token,
      new Date(Date.now() + res.data.expires_in * 1000),
      team_id,
    ]
  );

  console.log("🔁 Token refreshed for team", team_id);
}
