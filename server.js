const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6 });
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const sessions = new Map();
let activeAdminId = null;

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
  socket.on("admin:auth", password => {
    if (!ADMIN_PASSWORD || !safeEqual(password, ADMIN_PASSWORD)) {
      socket.emit("admin:error", "Admin password galat hai ya server password set nahi hai.");
      return;
    }
    if (activeAdminId && activeAdminId !== socket.id) {
      socket.emit("admin:error", "Admin Panel par pehle se ek admin logged in hai.");
      return;
    }
    activeAdminId = socket.id;
    socket.data.isAdmin = true;
    socket.join("admins");
    socket.emit("admin:ready", [...sessions.values()].map(s => ({ id: s.id, status: s.status, createdAt: s.createdAt })));
  });

  socket.on("admin:logout", () => {
    if (!socket.data.isAdmin) return;
    socket.leave("admins");
    socket.data.isAdmin = false;
    if (activeAdminId === socket.id) activeAdminId = null;
  });

  socket.on("admin:create-link", () => {
    if (!socket.data.isAdmin || activeAdminId !== socket.id) return;
    const id = crypto.randomBytes(18).toString("hex");
    sessions.set(id, { id, status: "waiting", createdAt: Date.now() });
    socket.emit("admin:link", `${process.env.PUBLIC_URL || ""}/share/${id}`);
    io.to("admins").emit("session:update", { id, status: "waiting" });
  });

  socket.on("participant:join", id => {
    const s = sessions.get(id);
    if (!s) return socket.emit("participant:error", "Link invalid hai ya session expire ho gaya.");
    socket.data.sessionId = id;
    socket.join(id);
    s.status = "connected";
    io.to("admins").emit("session:update", { id, status: s.status });
  });

  socket.on("admin:camera-control", ({ id, action } = {}) => {
    if (!socket.data.isAdmin || activeAdminId !== socket.id) return;
    const s = sessions.get(id);
    if (!s || !["on", "off"].includes(action)) return;
    io.to(id).emit("admin:camera-request", action);
    if (action === "off") {
      s.status = "connected";
      io.to("admins").emit("session:update", { id, status: s.status });
    }
  });

  socket.on("participant:camera-status", status => {
    const s = sessions.get(socket.data.sessionId);
    if (!s) return;
    s.status = status === "on" ? "camera-on" : "connected";
    io.to("admins").emit("session:update", { id: s.id, status: s.status });
  });

  socket.on("participant:camera-frame", data => {
    const s = sessions.get(socket.data.sessionId);
    if (!s || s.status !== "camera-on" || typeof data !== "string" || !data.startsWith("data:image/jpeg") || data.length > 1e6) return;
    io.to("admins").emit("camera:frame", { id: s.id, data, at: Date.now() });
  });

  socket.on("participant:photo", data => {
    const s = sessions.get(socket.data.sessionId);
    if (!s || typeof data !== "string" || !data.startsWith("data:image/") || data.length > 6e6) return;
    io.to("admins").emit("photo:received", { id: s.id, data, at: Date.now() });
  });

  socket.on("participant:stop", () => {
    const s = sessions.get(socket.data.sessionId);
    if (!s) return;
    s.status = "stopped";
    io.to("admins").emit("session:update", { id: s.id, status: "stopped" });
  });

  socket.on("disconnect", () => {
    if (activeAdminId === socket.id) activeAdminId = null;
    const s = sessions.get(socket.data.sessionId);
    if (s) {
      s.status = "disconnected";
      io.to("admins").emit("session:update", { id: s.id, status: "disconnected" });
    }
  });
});

server.listen(PORT, "0.0.0.0", () => console.log(`DeadTimer listening on ${PORT}`));
