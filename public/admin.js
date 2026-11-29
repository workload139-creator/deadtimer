const socket = io();
const $ = id => document.getElementById(id);
$("login").onclick = () => socket.emit("admin:auth", $("password").value);
$("password").addEventListener("keydown", e => { if (e.key === "Enter") $("login").click(); });
$("create").onclick = () => socket.emit("admin:create-link");
$("logout").onclick = () => { socket.emit("admin:logout"); $("dashboard").hidden = true; $("loginPanel").hidden = false; $("msg").textContent = "Logged out."; };
socket.on("admin:ready", items => {
  $("loginPanel").hidden = true; $("dashboard").hidden = false;
  $("msg").textContent = "Admin login successful.";
  items.forEach(renderSession);
});
socket.on("admin:error", msg => $("msg").textContent = msg);
socket.on("admin:link", url => {
  const a = document.createElement("a"); a.href = new URL(url, location.origin).href; a.textContent = a.href; a.target = "_blank";
  $("link").replaceChildren(a);
});
socket.on("session:update", renderSession);
socket.on("camera:frame", ({id, data}) => {
  let card = document.getElementById("camera-" + id);
  if (!card) {
    card = document.createElement("article"); card.className = "photo-card"; card.id = "camera-" + id;
    const title = document.createElement("p"); title.textContent = "Participant " + id.slice(0,8) + " · LIVE CAMERA";
    const img = document.createElement("img"); img.id = "camera-img-" + id; img.alt = "Participant's consented live camera";
    card.append(title, img); $("liveCameras").prepend(card);
  }
  $("camera-img-" + id).src = data;
});
socket.on("photo:received", ({id, data, at}) => {
  const card = document.createElement("article"); card.className = "photo-card";
  const heading = document.createElement("p"); heading.textContent = `Participant ${id.slice(0,8)} · ${new Date(at).toLocaleString()}`;
  const img = document.createElement("img"); img.src = data; img.alt = "Photo submitted by participant";
  const save = document.createElement("a"); save.href = data; save.download = `deadtimer-${id}-${at}.jpg`; save.textContent = "Save photo";
  card.append(heading, img, save); $("photos").prepend(card);
});
function renderSession(s) {
  let row = document.getElementById("session-" + s.id);
  if (!row) { row = document.createElement("div"); row.className = "session"; row.id = "session-" + s.id; $("sessions").prepend(row); }
  row.replaceChildren();
  const label = document.createElement("span"); label.textContent = `${s.id.slice(0,8)} — ${s.status || "connected"} `;
  const on = document.createElement("button"); on.textContent = "Request camera ON"; on.onclick = () => socket.emit("admin:camera-control", {id:s.id, action:"on"});
  const off = document.createElement("button"); off.textContent = "Camera OFF"; off.className = "secondary"; off.onclick = () => socket.emit("admin:camera-control", {id:s.id, action:"off"});
  row.append(label, on, off);
}
