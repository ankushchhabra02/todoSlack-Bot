import express from "express";
import axios from "axios";
import { pool } from "./db.js";
const router = express.Router();

const ZOHO_BASE = "https://accounts.zoho.in"; 

router.get("/auth", (req, res) => {
    const scopes = [
        "Desk.tickets.ALL",
        "Desk.contacts.ALL",
        "Desk.basic.READ",
        "Desk.search.READ"
      ].join(",");
    
      const url = `${ZOHO_BASE}/oauth/v2/auth?scope=${scopes}&client_id=${process.env.ZOHO_CLIENT_ID}&response_type=code&access_type=offline&redirect_uri=${process.env.ZOHO_REDIRECT_URL}`;
    
      res.redirect(url);
});

router.get("/callback", async (req, res) => {
  const code = req.query.code;

  const resp = await axios.post(`${ZOHO_BASE}/oauth/v2/token`, null, {
    params: {
      grant_type: "authorization_code",
      client_id: process.env.ZOHO_CLIENT_ID,
      client_secret: process.env.ZOHO_CLIENT_SECRET,
      redirect_uri: process.env.ZOHO_REDIRECT_URL,
      code,
    }
  });

  const data = resp.data;

  await pool.query(
    `INSERT INTO zoho_tokens (access_token, refresh_token, expires_at)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE 
        access_token = VALUES(access_token),
        refresh_token = VALUES(refresh_token),
        expires_at = VALUES(expires_at)
    `,
    [
      data.access_token,
      data.refresh_token,
      new Date(Date.now() + (data.expires_in * 1000))
    ]
  );

  res.send("Zoho Desk connected!");
});

export default router;
