import express from "express";
import axios from "axios";
const router = express.Router();
import { pool } from "./db.js";
import { syncWorkspace } from "./sync.js";

router.get("/install", (req, res) => {
  const scopes = process.env.OAUTH_SCOPES;
  const url =
    `https://slack.com/oauth/v2/authorize?client_id=${process.env.SLACK_CLIENT_ID}` +
    `&scope=${encodeURIComponent(scopes)}` +
    `&redirect_uri=${encodeURIComponent(process.env.OAUTH_REDIRECT_URL)}`;
  res.redirect(url);
});
router.get("/test", (req, res) => {
  res.send("OAUTH ROUTER LOADED");
});
router.get("/callback", async (req, res) => {
  const code = req.query.code;

  const resp = await axios.post(
    "https://slack.com/api/oauth.v2.access",
    {},
    {
      params: {
        client_id: process.env.SLACK_CLIENT_ID,
        client_secret: process.env.SLACK_CLIENT_SECRET,
        code,
        redirect_uri: process.env.OAUTH_REDIRECT_URL,
      },
    }
  );

  const data = resp.data;
  if (!data.ok) return res.send("OAuth Error");

  await pool.query(
    `INSERT INTO workspace_tokens 
     (team_id, team_name, bot_user_id, bot_token, refresh_token, expires_at, raw_oauth)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE 
       bot_token = VALUES(bot_token),
       refresh_token = VALUES(refresh_token),
       expires_at = VALUES(expires_at)`,
    [
      data.team.id,
      data.team.name,
      data.bot_user_id,
      data.access_token,
      data.refresh_token,
      new Date(Date.now() + data.expires_in * 1000),
      JSON.stringify(data),
    ]
  );

  await syncWorkspace(data.team.id);

  res.send("Slack App Installed!");
});

export default router;
