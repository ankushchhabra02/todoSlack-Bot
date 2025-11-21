import axios from "axios";
import { pool } from "./db.js";
const ZOHO_BASE = "https://accounts.zoho.in";

export async function getZohoToken() {
    const [rows] = await pool.query("SELECT * FROM zoho_tokens LIMIT 1");
    const token = rows[0];
  
    if (!token) throw new Error("Zoho not connected");
  
    if (new Date(token.expires_at) > new Date()) {
      return token.access_token;
    }
  
    const resp = await axios.post(`${ZOHO_BASE}/oauth/v2/token`, null, {
      params: {
        grant_type: "refresh_token",
        refresh_token: token.refresh_token,
        client_id: process.env.ZOHO_CLIENT_ID,
        client_secret: process.env.ZOHO_CLIENT_SECRET,
      }
    });
  
    const data = resp.data;
  
    await pool.query(
      `UPDATE zoho_tokens SET access_token=?, expires_at=?`,
      [
        data.access_token,
        new Date(Date.now() + (data.expires_in * 1000))
      ]
    );
  
    return data.access_token;
  }
  