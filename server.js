const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 8e6 });
const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;
const sessions = new Map();

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));
app.get("/admin", (_req, res) => res.sendFile(__dirname + "/public/admin.html"));
app.get("/share/:id", (_req, res) => res.sendFile(__dirname + "/public/share.html"));

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

io.on("connection", socket => {
  socket.on("admin:auth", token => {
    if (!ADMIN_TOKEN || !safeEqual(token, ADMIN_TOKEN)) {
      socket.emit("admin:error", "Admin token galat hai.");
      return;
    }
    socket.data.isAdmin = true;
    socket.join("admins");
    socket.emit("admin:ready", [...sessions.values()].map(s => ({
      id: s.id, status: s.status, createdAt: s.createdAt
    })));
  });

  socket.on("admin:create-link", () => {
    if (!socket.data.isAdmin) return;
    const id = crypto.randomBytes(18).toString("hex");
    sessions.set(id, { id, status: "waiting", createdAt: Date.now(), photo: null });
    socket.emit("admin:link", `${process.env.PUBLIC_URL || ""}/share/${id}`);
    io.to("admins").emit("session:update", { id, status: "waiting" });
  });

  socket.on("participant:join", id => {
    const s = sessions.get(id);
    if (!s) return socket.emit("participant:error", "Link expired ya invalid hai.");
    socket.data.sessionId = id;
    socket.join(id);
    s.status = "connected";
    io.to("admins").emit("session:update", { id, status: s.status });
  });

  socket.on("participant:camera-status", status => {
    const id = socket.data.sessionId;
    const s = sessions.get(id);
    if (!s) return;
    s.status = status === "on" ? "camera-on" : "connected";
    io.to("admins").emit("session:update", { id, status: s.status });
  });

  socket.on("participant:photo", data => {
    const id = socket.data.sessionId;
    const s = sessions.get(id);
    if (!s || typeof data !== "string" || !data.startsWith("data:image/") || data.length > 6e6) return;
    s.photo = { data, at: Date.now() };
    io.to("admins").emit("photo:received", { id, data, at: s.photo.at });
  });

  socket.on("participant:stop", () => {
    const id = socket.data.sessionId;
    const s = sessions.get(id);
    if (!s) return;
    s.status = "stopped";
    io.to("admins").emit("session:update", { id, status: "stopped" });
  });

  socket.on("disconnect", () => {
    const id = socket.data.sessionId;
    const s = sessions.get(id);
    if (s && s.status !== "stopped") {
      s.status = "disconnected";
      io.to("admins").emit("session:update", { id, status: "disconnected" });
    }
  });
});

server.listen(PORT, "0.0.0.0", () => console.log(`DeadTimer listening on ${PORT}`));
