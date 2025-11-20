import express from "express";
import bodyParser from "body-parser";
import dotenv from "dotenv";
import cors from "cors";
dotenv.config();

import oauthRouter from "./oauth.js";     
import eventsRouter from "./events.js";   
import dashboardRouter from "./dashboard.js";

const app = express();
app.use(bodyParser.json());
app.use(cors());
app.use("/slack/oauth", oauthRouter);     
app.use("/slack", eventsRouter);          
app.use("/dashboard", dashboardRouter);
app.get("/", (req, res) => res.send("Slack ToDo Manager Running"));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`⚡ Bot running on ${PORT}`));

export default app;
