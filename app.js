import express from "express";
import bodyParser from "body-parser";
import dotenv from "dotenv";
import cors from "cors";
import zohoRouter from "./zoho.js";

dotenv.config();

import oauthRouter from "./oauth.js";
import eventsRouter from "./events.js";
import dashboardRouter from "./dashboard.js";

import http from "http";
import { Server } from "socket.io";

const app = express();
app.use(bodyParser.json());
app.use(cors());

// Routers
app.use("/slack/oauth", oauthRouter);
app.use("/slack", eventsRouter);
app.use("/dashboard", dashboardRouter);
app.use("/zoho", zohoRouter);

app.get("/", (req, res) => res.send("Slack ToDo Manager Running"));

const server = http.createServer(app); 
const io = new Server(server, {
  cors: {
    origin: "*", 
    methods: ["GET", "POST"],
  },
});

app.set("io", io);

io.on("connection", (socket) => {
  console.log("🟢 Dashboard Connected:", socket.id);

  socket.on("disconnect", () => {
    console.log("🔴 Dashboard Disconnected:", socket.id);
  });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`⚡ Bot & Dashboard Server running on ${PORT}`);
});

export default app;
