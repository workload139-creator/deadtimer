const socket = io();
const $ = id => document.getElementById(id);
let authed = false;
$("login").onclick = () => socket.emit("admin:auth", $("token").value);
$("create").onclick = () => socket.emit("admin:create-link");
socket.on("admin:ready", items => { authed = true; $("create").disabled = false; $("msg").textContent = "Connected"; items.forEach(renderSession); });
socket.on("admin:error", msg => $("msg").textContent = msg);
socket.on("admin:link", url => { const full = new URL(url, location.origin).href; $("link").innerHTML = ""; const a = document.createElement("a"); a.href = full; a.textContent = full; a.target = "_blank"; $("link").append(a); });
socket.on("session:update", renderSession);
socket.on("photo:received", ({id, data, at}) => {
  const card = document.createElement("article"); card.className = "photo-card";
  const heading = document.createElement("p"); heading.textContent = `Participant ${id.slice(0,8)} · ${new Date(at).toLocaleString()}`;
  const img = document.createElement("img"); img.src = data; img.alt = "Participant-submitted photo";
  const download = document.createElement("a"); download.href = data; download.download = `deadtimer-${id}-${at}.jpg`; download.textContent = "Save photo";
  card.append(heading, img, download); $("photos").prepend(card);
});
function renderSession(s) {
  const row = document.createElement("div"); row.className = "session";
  row.textContent = `${s.id.slice(0,8)} — ${s.status || "connected"}`;
  $("sessions").prepend(row);
}
