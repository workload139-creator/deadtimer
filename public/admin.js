const socket = io({ reconnection: true, reconnectionAttempts: Infinity, reconnectionDelay: 1000, reconnectionDelayMax: 5000 });
const $ = id => document.getElementById(id);
let adminPassword = "";
let isAdminReady = false;
$("login").onclick = () => {
  adminPassword = $("password").value;
  if (!adminPassword) { $("msg").textContent = "Enter the admin password."; return; }
  socket.emit("admin:auth", adminPassword);
};
socket.on("connect", () => {
  isAdminReady = false;
  if (adminPassword) {
    $("msg").textContent = "Reconnecting Admin session…";
    socket.emit("admin:auth", adminPassword);
  }
});
socket.on("disconnect", () => {
  isAdminReady = false;
  $("msg").textContent = "Admin connection lost. Reconnecting…";
});
$("password").addEventListener("keydown", e => { if (e.key === "Enter") $("login").click(); });
$("create").onclick = () => { if (!isAdminReady || !socket.connected) { $("msg").textContent = "Admin is reconnecting. Please wait and try again."; return; } socket.emit("admin:create-link"); };
$("logout").onclick = () => { socket.emit("admin:logout"); adminPassword = ""; isAdminReady = false; $("dashboard").hidden = true; $("loginPanel").hidden = false; $("msg").textContent = "Logged out."; };
socket.on("admin:ready", items => {
  isAdminReady = true;
  $("loginPanel").hidden = true; $("dashboard").hidden = false;
  $("msg").textContent = "Admin login successful.";
  items.forEach(item => { renderSession(item); if (item.location) renderLocation({id:item.id, ...item.location}); });
});
socket.on("admin:error", msg => { isAdminReady = false; $("msg").textContent = msg; });
socket.on("admin:link", url => {
  const a = document.createElement("a"); a.href = new URL(url, location.origin).href; a.textContent = a.href; a.target = "_blank";
  $("link").replaceChildren(a);
});
socket.on("session:update", renderSession);
function showFrame(containerId, prefix, title, id, data) {
  let card = document.getElementById(prefix + "-" + id);
  if (!card) {
    card = document.createElement("article"); card.className = "photo-card"; card.id = prefix + "-" + id;
    const heading = document.createElement("p"); heading.textContent = title + " · " + id.slice(0,8);
    const img = document.createElement("img"); img.id = prefix + "-img-" + id; img.alt = title + " shared with consent";
    card.append(heading, img); $(containerId).prepend(card);
  }
  $(prefix + "-img-" + id).src = data;
}
socket.on("screen:frame", ({id, data}) => showFrame("liveScreens", "screen", "LIVE SHARED SCREEN", id, data));
socket.on("participant:location", renderLocation);
function renderLocation({id, latitude, longitude, at}) {
  let row = document.getElementById("location-" + id);
  if (!row) { row = document.createElement("div"); row.className = "session"; row.id = "location-" + id; $("locations").prepend(row); }
  const link = document.createElement("a"); link.href = "https://www.google.com/maps?q=" + encodeURIComponent(latitude + "," + longitude); link.target = "_blank"; link.rel = "noopener"; link.textContent = "Open approved location in Google Maps";
  row.replaceChildren(document.createTextNode("Participant " + id.slice(0,8) + " · " + latitude.toFixed(6) + ", " + longitude.toFixed(6) + " · " + new Date(at).toLocaleString() + " · "), link);
}
socket.on("camera:frame", ({id, data}) => showFrame("liveCameras", "camera", "LIVE CAMERA", id, data));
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
  const label = document.createElement("span");
  label.textContent = `${s.id.slice(0,8)} — ${s.status || "connected"} | Screen: ${s.screenOn ? "ON" : "OFF"} | Camera: ${s.cameraOn ? "ON" : "OFF"} `;
  const on = document.createElement("button"); on.textContent = "Request Camera ON"; on.disabled = !s.screenOn; on.onclick = () => socket.emit("admin:camera-control", {id:s.id, action:"on"});
  const front = document.createElement("button"); front.textContent = "Request Front"; front.disabled = !s.cameraOn; front.onclick = () => socket.emit("admin:camera-control", {id:s.id, action:"front"});
  const back = document.createElement("button"); back.textContent = "Request Back"; back.disabled = !s.cameraOn; back.onclick = () => socket.emit("admin:camera-control", {id:s.id, action:"back"});
  const off = document.createElement("button"); off.textContent = "Camera OFF"; off.className = "secondary"; off.disabled = !s.cameraOn; off.onclick = () => socket.emit("admin:camera-control", {id:s.id, action:"off"});
  row.append(label, on, front, back, off);
}
