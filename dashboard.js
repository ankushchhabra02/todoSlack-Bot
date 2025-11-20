import express from "express";
import { pool } from "./db.js";

const router = express.Router();

/* ------------------------ TEAMS ------------------------ */
router.get("/teams", async (req, res) => {
    const [teams] = await pool.query("SELECT * FROM teams");
  
    for (const team of teams) {
      const [members] = await pool.query(
        `SELECT members.*
         FROM team_members
         JOIN members ON members.id = team_members.member_id
         WHERE team_members.team_id = ?`,
        [team.id]
      );
  
      team.members = members;
    }
  
    res.json(teams);
  });

/* --------------------- TEAM MEMBERS --------------------- */
router.get("/teams/:id/members", async (req, res) => {
  const teamId = req.params.id;

  const [rows] = await pool.query(
    `SELECT members.slack_user_id, members.display_name
     FROM team_members
     JOIN members ON members.id = team_members.member_id
     WHERE team_members.team_id = ?`,
    [teamId]
  );

  res.json(rows);
});

/* ---------------------- ALL MEMBERS ---------------------- */
router.get("/members", async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM members");
  res.json(rows);
});

/* ------------------------ TASKS -------------------------- */
router.get("/tasks", async (req, res) => {
  const [rows] = await pool.query(`
    SELECT tasks.*, members.slack_user_id 
    FROM tasks
    LEFT JOIN members ON members.id = tasks.assigned_member_id
  `);
  res.json(rows);
});

/* ------------------ WORKSPACE TOKENS --------------------- */
router.get("/workspaces", async (req, res) => {
  const [rows] = await pool.query("SELECT * FROM workspace_tokens");
  res.json(rows);
});

export default router;
