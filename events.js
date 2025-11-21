import express from "express";
import crypto from "crypto";
const router = express.Router();
import { pool } from "./db.js";
import { postMessage, postEphemeral } from "./slack_api.js";
import { syncChannelMembers, syncWorkspace } from "./sync.js";
import { getZohoToken } from "./zoho_auth.js";
import axios from "axios";

const SLACK_SECRET = process.env.SLACK_SIGNING_SECRET;

/* ----------------- Verify Slack Signature -------------------- */
function verifySlackRequest(req, res, next) {
  const timestamp = req.headers["x-slack-request-timestamp"];
  const sig = req.headers["x-slack-signature"];
  const body = JSON.stringify(req.body);

  const base = `v0:${timestamp}:${body}`;
  const hmac = crypto.createHmac("sha256", SLACK_SECRET).update(base).digest("hex");
  const mySig = `v0=${hmac}`;

  if (mySig !== sig) return res.status(401).send("Bad signature");
  next();
}

/* ---------------------- Helper ------------------------- */
async function ensureMember(slack_user) {
  const [rows] = await pool.query(
    "SELECT id FROM members WHERE slack_user_id=?",
    [slack_user]
  );
  if (rows.length) return rows[0].id;

  const [insert] = await pool.query(
    "INSERT INTO members (slack_user_id) VALUES (?)",
    [slack_user]
  );
  return insert.insertId;
}

/* ---------------------- Event Handler ----------------------- */
router.post("/events", verifySlackRequest, async (req, res) => {
  const io = req.app.get("io");
  console.log("📥 Incoming event from Slack", Date.now());
  const payload = req.body;
// Ignore Slack retries
if (req.headers["x-slack-retry-num"]) {
  console.log("⚠️ Ignoring Slack retry event", req.headers["x-slack-retry-num"]);
  return res.status(200).send();
}
  if (payload.type === "url_verification") {
    return res.json({ challenge: payload.challenge });
  }

  res.status(200).send(); // ACK Slack

  if (!payload.event) return;
  const { event, team_id } = payload;

  /* 🔄 Sync on channel join */
  if (event.type === "member_joined_channel") {
    await syncChannelMembers(team_id, event.channel);
    return;
  }

  /* 💬 Ignore everything except bot mentions */
  const botId = req.body.authorizations[0].user_id;
  if (!event.text || !event.text.includes(`<@${botId}>`)) {
    return;
  }

  const text = event.text;
  const channel = event.channel;
  const user = event.user;

  // Remove bot mention
  const cleaned = text.replace(`<@${botId}>`, "").trim();
  const parts = cleaned.split(/\s+/);
  const cmd = parts[0].toLowerCase();

  /* ==============================================
     COMMAND: add
     @todo-bot add "Task title" @user
  ================================================= */
  if (cmd === "add") {
    const titleMatch = cleaned.match(/"([^"]+)"/);
    if (!titleMatch)
      return postEphemeral(team_id, channel, user, 'Format: add "title" @user');

    const title = titleMatch[1];

    const userMatch = cleaned.match(/<@([^>]+)>$/);
    if (!userMatch)
      return postEphemeral(team_id, channel, user, "You must mention a user.");

    const assigneeSlackId = userMatch[1];
    const memberId = await ensureMember(assigneeSlackId);

    const [insert] = await pool.query(
      "INSERT INTO tasks (title, assigned_member_id, created_by) VALUES (?,?,?)",
      [title, memberId, user]
    );
    io.emit("tasksUpdated");
    return postMessage(
      team_id,
      channel,
      `🆕 Task *#${insert.insertId}* created for <@${assigneeSlackId}>: *${title}*`
    );
  }

  /* ==============================================
     COMMAND: pending
     @todo-bot pending @user
  ================================================= */
  if (cmd === "pending") {
    const userMatch = cleaned.match(/<@([^>]+)>$/);
    if (!userMatch)
      return postEphemeral(team_id, channel, user, "Usage: pending @user");

    const slackId = userMatch[1];

    const [m] = await pool.query(
      "SELECT id FROM members WHERE slack_user_id=?",
      [slackId]
    );
    if (!m.length)
      return postMessage(team_id, channel, `<@${slackId}> has no tasks.`);

    const memberId = m[0].id;

    const [tasks] = await pool.query(
      'SELECT id, title FROM tasks WHERE assigned_member_id=? AND status="pending"',
      [memberId]
    );

    if (!tasks.length)
      return postMessage(team_id, channel, `<@${slackId}> has no pending tasks.`);

    let msg = `📝 Pending tasks for <@${slackId}>:\n`;
    tasks.forEach((t) => (msg += `• #${t.id}: ${t.title}\n`));

    return postMessage(team_id, channel, msg);
  }

  /* ==============================================
     COMMAND: done
     @todo-bot done 12
  ================================================= */
  if (cmd === "done") {
    const id = parseInt(parts[1]);
    if (!id) return postEphemeral(team_id, channel, user, "Usage: done <task_id>");

    await pool.query(
      'UPDATE tasks SET status="done", completed_at=NOW() WHERE id=?',
      [id]
    );
    io.emit("tasksUpdated");
    return postMessage(team_id, channel, `✅ Task #${id} marked complete.`);
  }

  /* ==============================================
     COMMAND: teams
  ================================================= */
  if (cmd === "teams") {
    const [rows] = await pool.query("SELECT team_name FROM teams");
    if (!rows.length) return postMessage(team_id, channel, "No teams exist.");

    let msg = "*Teams:*\n";
    rows.forEach((t) => (msg += `• ${t.team_name}\n`));
    return postMessage(team_id, channel, msg);
  }

  /* ==============================================
     COMMAND: team members <name>
  ================================================= */
  if (cmd === "team" && parts[1] === "members") {
    const teamName = parts.slice(2).join(" ");

    const [t] = await pool.query(
      "SELECT id FROM teams WHERE team_name=?",
      [teamName]
    );
    if (!t.length) return postMessage(team_id, channel, "Team not found.");

    const teamId = t[0].id;

    const [members] = await pool.query(
      `SELECT slack_user_id FROM members 
       JOIN team_members ON members.id = team_members.member_id
       WHERE team_members.team_id=?`,
      [teamId]
    );

    if (!members.length)
      return postMessage(team_id, channel, "Team has no members.");

    let msg = `*Members of ${teamName}:*\n`;
    members.forEach((m) => (msg += `• <@${m.slack_user_id}>\n`));

    return postMessage(team_id, channel, msg);
  }
  if (cmd === "team" && parts[1] === "create") {
    const teamName = parts.slice(2).join(" ").trim();
    if (!teamName)
      return postEphemeral(team_id, channel, user, "Usage: team create <team-name>");
  
    const [existing] = await pool.query(
      "SELECT id FROM teams WHERE team_name=?",
      [teamName]
    );
    if (existing.length)
      return postMessage(team_id, channel, `Team *${teamName}* already exists.`);
  
    await pool.query("INSERT INTO teams (team_name) VALUES (?)", [teamName]);
    io.emit("teamsUpdated"); 
    return postMessage(team_id, channel, `🆕 Team *${teamName}* created.`);
  }
  if (cmd === "team" && parts[1] === "delete") {
    const teamName = parts.slice(2).join(" ").trim();
    if (!teamName)
      return postEphemeral(team_id, channel, user, "Usage: team delete <team-name>");
  
    const [team] = await pool.query(
      "SELECT id FROM teams WHERE team_name=?",
      [teamName]
    );
    if (!team.length)
      return postMessage(team_id, channel, `Team *${teamName}* does not exist.`);
  
    const teamId = team[0].id;
  
    await pool.query("DELETE FROM team_members WHERE team_id=?", [teamId]);
    await pool.query("DELETE FROM teams WHERE id=?", [teamId]);
    io.emit("teamsUpdated");   
    io.emit("membersUpdated");
    return postMessage(team_id, channel, `🗑️ Team *${teamName}* deleted.`);
  }
 
  if (cmd === "team" && parts[1] === "add") {
    const teamName = parts[2];
    if (!teamName)
      return postEphemeral(team_id, channel, user, "Usage: team add <team-name> @user");
  
    const userMatch = cleaned.match(/<@([^>]+)>$/);
    if (!userMatch)
      return postEphemeral(team_id, channel, user, "You must mention a user.");
  
    const slackId = userMatch[1];
    const memberId = await ensureMember(slackId);
  
    const [team] = await pool.query(
      "SELECT id FROM teams WHERE team_name=?",
      [teamName]
    );
    if (!team.length)
      return postMessage(team_id, channel, `Team *${teamName}* not found.`);
  
    const teamId = team[0].id;
  
    const [existing] = await pool.query(
      "SELECT * FROM team_members WHERE team_id=? AND member_id=?",
      [teamId, memberId]
    );
    if (existing.length)
      return postMessage(team_id, channel, `<@${slackId}> is already in *${teamName}*.`);
  
    await pool.query(
      "INSERT INTO team_members (team_id, member_id) VALUES (?,?)",
      [teamId, memberId]
    );
    io.emit("teamsUpdated");   
    io.emit("membersUpdated"); 
    return postMessage(team_id, channel, `➕ Added <@${slackId}> to *${teamName}*.`);
  }
  if (cmd === "team" && parts[1] === "remove") {
    const teamName = parts[2];
    if (!teamName)
      return postEphemeral(team_id, channel, user, "Usage: team remove <team-name> @user");
  
    const userMatch = cleaned.match(/<@([^>]+)>$/);
    if (!userMatch)
      return postEphemeral(team_id, channel, user, "You must mention a user.");
  
    const slackId = userMatch[1];
  
    const [m] = await pool.query(
      "SELECT id FROM members WHERE slack_user_id=?",
      [slackId]
    );
    if (!m.length)
      return postMessage(team_id, channel, `<@${slackId}> is not in this workspace.`);
  
    const memberId = m[0].id;
  
    const [team] = await pool.query(
      "SELECT id FROM teams WHERE team_name=?",
      [teamName]
    );
    if (!team.length)
      return postMessage(team_id, channel, `Team *${teamName}* not found.`);
  
    const teamId = team[0].id;
  
    const [existing] = await pool.query(
      "SELECT * FROM team_members WHERE team_id=? AND member_id=?",
      [teamId, memberId]
    );
    if (!existing.length)
      return postMessage(team_id, channel, `<@${slackId}> is not in *${teamName}*.`);
  
    await pool.query(
      "DELETE FROM team_members WHERE team_id=? AND member_id=?",
      [teamId, memberId]
    );
    io.emit("teamsUpdated");    // 🔥 NEW
    io.emit("membersUpdated"); 
    return postMessage(team_id, channel, `➖ Removed <@${slackId}> from *${teamName}*.`);
  }
  if (cmd === "ticket") {
    const title = parts.slice(1).join(" ");
    if (!title) return postEphemeral(team_id, channel, user, "Usage: ticket <title>");
  
    const access_token = await getZohoToken();
  
    const resp = await axios.post(
      "https://desk.zoho.in/api/v1/tickets",
      {
        subject: title,
        departmentId: process.env.ZOHO_DEPARTMENT_ID,
        contactId:"237754000000328001"
      },
      {
        headers: { Authorization: `Zoho-oauthtoken ${access_token}` }
      }
    );
  
    const ticket = resp.data;
  
    return postMessage(
      team_id,
      channel,
      `🎫 Zoho Ticket Created: *${ticket.ticketNumber}* — ${title}`
    );
  }
  if (cmd === "list") {
    const access_token = await getZohoToken();
  
    const resp = await axios.get(
      "https://desk.zoho.in/api/v1/tickets?limit=10",
      {
        headers: { Authorization: `Zoho-oauthtoken ${access_token}` }
      }
    );
  
    const tickets = resp.data.data
      .map(t => `• *${t.ticketNumber}* — ${t.subject} _(status: ${t.status})_`)
      .join("\n");
  
    return postMessage(team_id, channel, `📋 *Recent Tickets*\n${tickets}`);
  }
  if (cmd === "close") {
    const ticketNumber = parts[1];
    if (!ticketNumber)
      return postEphemeral(team_id, channel, user, "Usage: close <ticketNumber>");
  
    const access_token = await getZohoToken();
  
    // 1) Search ticket by number
    const search = await axios.get(
      `https://desk.zoho.in/api/v1/tickets/search?ticketNumber=${ticketNumber}`, // Use query parameter
      {
        headers: { Authorization: `Zoho-oauthtoken ${access_token}` }
      }
    );
  
    if (!search.data.data.length) {
      return postMessage(team_id, channel, `❌ Ticket *${ticketNumber}* not found.`);
    }
  
    const ticketId = search.data.data[0].id;
  
    // 2) Close ticket
    await axios.patch(
      `https://desk.zoho.in/api/v1/tickets/${ticketId}`,
      { status: "Closed" },
      {
        headers: { Authorization: `Zoho-oauthtoken ${access_token}` }
      }
    );
  
    return postMessage(
      team_id,
      channel,
      `✔ Ticket *${ticketNumber}* has been closed`
    );
  }
  
  return postEphemeral(team_id, channel, user, "Unknown command.");
});

export default router;
