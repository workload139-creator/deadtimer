const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6 });
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
// Reusable invite URL: participants receive their own server-side session IDs on join.
const SHARED_INVITE_ID = "0f54939428a80332658dc7a68adfc15810db";
const sessions = new Map();
const PERMANENT_INVITE_ID = "0f54939428a80332658dc7a68adfc15810db";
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
function updateSession(s) {
  io.to("admins").emit("session:update", {
    id: s.id, status: s.status, screenOn: !!s.screenOn, cameraOn: !!s.cameraOn
  });
}

io.on("connection", socket => {
  socket.on("admin:auth", password => {
    if (!ADMIN_PASSWORD || !safeEqual(password, ADMIN_PASSWORD)) {
      socket.emit("admin:error", "Incorrect admin password or ADMIN_PASSWORD is not configured.");
      return;
    }
    if (activeAdminId && activeAdminId !== socket.id) {
      socket.emit("admin:error", "An admin is already logged in.");
      return;
    }
    activeAdminId = socket.id;
    socket.data.isAdmin = true;
    socket.join("admins");
    socket.emit("admin:ready", [...sessions.values()].map(s => ({
      id: s.id, status: s.status, screenOn: !!s.screenOn, cameraOn: !!s.cameraOn, location: s.lastLocation || null
    })));
    // Restore the latest consented screen frame when the admin logs back in.
    for (const s of sessions.values()) {
      if (s.screenOn && s.lastScreenFrame) {
        socket.emit("screen:frame", { id: s.id, data: s.lastScreenFrame, at: Date.now() });
      }
    }
  });

  socket.on("admin:logout", () => {
    if (!socket.data.isAdmin) return;
    socket.leave("admins");
    socket.data.isAdmin = false;
    if (activeAdminId === socket.id) activeAdminId = null;
  });

  socket.on("admin:create-link", () => {
    if (!socket.data.isAdmin || activeAdminId !== socket.id) return;
    socket.emit("admin:link", `${process.env.PUBLIC_URL || "https://deadtimer.onrender.com"}/share/${PERMANENT_INVITE_ID}`);
  });

  socket.on("participant:join", payload => {
    const inviteId = typeof payload === "string" ? payload : payload && payload.inviteId;
    const participantId = typeof payload === "object" && payload ? payload.participantId : null;
    if (inviteId !== PERMANENT_INVITE_ID || typeof participantId !== "string" || !/^[a-f0-9-]{36}$/i.test(participantId)) return socket.emit("participant:error", "Invalid sharing invitation.");
    const id = participantId.toLowerCase();
    let s = sessions.get(id);
    if (!s) { s = { id, inviteId, status: "waiting", createdAt: Date.now(), screenOn: false, cameraOn: false }; sessions.set(id, s); }
    socket.data.sessionId = id;
    socket.join(id);
    s.status = "connected";
    updateSession(s);
  });

  socket.on("participant:screen-status", on => {
    const s = sessions.get(socket.data.sessionId);
    if (!s) return;
    s.screenOn = on === true;
    if (!s.screenOn) s.status = "connected";
    else s.status = "screen-sharing";
    updateSession(s);
  });

  socket.on("participant:screen-frame", data => {
    const s = sessions.get(socket.data.sessionId);
    if (!s || !s.screenOn || typeof data !== "string" || !data.startsWith("data:image/jpeg") || data.length > 1e6) return;
     s.lastScreenFrame = data;
    io.to("admins").emit("screen:frame", { id: s.id, data, at: Date.now() });
  });

  socket.on("admin:camera-control", ({ id, action, facing } = {}) => {
    if (!socket.data.isAdmin || activeAdminId !== socket.id) return;
    const s = sessions.get(id);
    if (!s || !s.screenOn) return;
    if (action === "off") {
      io.to(id).emit("admin:camera-request", { action: "off" });
      s.cameraOn = false;
      updateSession(s);
      return;
    }
    if (action === "on") io.to(id).emit("admin:camera-request", { action: "on" });
    if (action === "front" || action === "back") {
      io.to(id).emit("admin:camera-request", { action: "change", facing: action === "front" ? "user" : "environment" });
    }
  });

  socket.on("participant:location", point => {
    const s = sessions.get(socket.data.sessionId);
    if (!s || !point || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) return;
    if (Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) return;
     s.lastLocation = { latitude: point.latitude, longitude: point.longitude, at: Number.isFinite(point.at) ? point.at : Date.now() };
    io.to("admins").emit("participant:location", { id: s.id, ...s.lastLocation });
  });

  socket.on("participant:camera-status", on => {
    const s = sessions.get(socket.data.sessionId);
    if (!s) return;
    s.cameraOn = on === true;
    updateSession(s);
  });

  socket.on("participant:camera-frame", data => {
    const s = sessions.get(socket.data.sessionId);
    if (!s || !s.cameraOn || typeof data !== "string" || !data.startsWith("data:image/jpeg") || data.length > 1e6) return;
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
    s.screenOn = false;
    s.cameraOn = false;
    s.status = "stopped";
    updateSession(s);
  });

  socket.on("disconnect", () => {
    if (activeAdminId === socket.id) activeAdminId = null;
    const s = sessions.get(socket.data.sessionId);
    if (s) {
      s.screenOn = false;
      s.cameraOn = false;
      s.status = "disconnected";
      updateSession(s);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => console.log(`DeadTimer listening on ${PORT}`));
