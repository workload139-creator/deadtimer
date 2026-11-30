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
$("copyLink").onclick = async () => { const url = $("permanentLink").href; try { await navigator.clipboard.writeText(url); $("linkStatus").textContent = "Permanent sharing link copied."; } catch { $("linkStatus").textContent = "Copy unavailable. Select and copy the link above."; } };
$("logout").onclick = () => { socket.emit("admin:logout"); adminPassword = ""; isAdminReady = false; $("dashboard").hidden = true; $("loginPanel").hidden = false; $("msg").textContent = "Logged out."; };
socket.on("admin:ready", items => {
  isAdminReady = true;
  $("loginPanel").hidden = true; $("dashboard").hidden = false;
  $("msg").textContent = "Admin login successful.";
  items.forEach(item => { renderSession(item); if (item.location) renderLocation({id:item.id, ...item.location}); });
});
socket.on("admin:error", msg => { isAdminReady = false; $("msg").textContent = msg; });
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


// Admin-only media inspection helper. Files stay in the browser; no face recognition.
let intelFile = null;
let intelObjectUrl = null;
let intelDetails = "";
const intel = id => document.getElementById(id);
function intelBytes(n) {
  if (!Number.isFinite(n)) return "Unknown";
  const units = ["B","KB","MB","GB"]; let i=0, v=n;
  while (v >= 1024 && i < units.length-1) { v/=1024; i++; }
  return v.toFixed(i ? 2 : 0) + " " + units[i];
}
intel("intelFile").addEventListener("change", async event => {
  const file = event.target.files && event.target.files[0];
  intelFile = file || null;
  intel("intelPreview").replaceChildren();
  intel("intelResults").replaceChildren();
  intel("intelMeta").textContent = "Reading file…";
  ["intelLens","intelBing","intelCopy"].forEach(id => intel(id).disabled = !file);
  if (intelObjectUrl) URL.revokeObjectURL(intelObjectUrl);
  if (!file) { intel("intelMeta").textContent = "No file selected."; return; }
  intelObjectUrl = URL.createObjectURL(file);
  const card = document.createElement("article"); card.className = "photo-card";
  if (file.type.startsWith("image/")) {
    const img = document.createElement("img"); img.src = intelObjectUrl; img.alt = "Selected image preview";
    card.append(img); intel("intelPreview").append(card);
  } else if (file.type.startsWith("video/")) {
    const video = document.createElement("video"); video.src = intelObjectUrl; video.controls = true; video.preload = "metadata";
    card.append(video); intel("intelPreview").append(card);
  }
  let dimensions = "Not available", duration = "Not applicable";
  try {
    if (file.type.startsWith("image/")) {
      const dims = await new Promise((resolve,reject) => {
        const img = new Image(); img.onload=()=>resolve(img.naturalWidth+" × "+img.naturalHeight); img.onerror=reject; img.src=intelObjectUrl;
      }); dimensions = dims;
    } else if (file.type.startsWith("video/")) {
      duration = await new Promise(resolve => {
        const v=document.createElement("video"); v.preload="metadata"; v.onloadedmetadata=()=>resolve(Number.isFinite(v.duration)?v.duration.toFixed(2)+" seconds":"Unknown"); v.onerror=()=>resolve("Unreadable"); v.src=intelObjectUrl;
      });
    }
  } catch (_) { dimensions = "Could not read"; }
  let digest = "Unavailable";
  try { const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer()); digest = [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,"0")).join(""); } catch (_) {}
  intelDetails = [
    "File: "+file.name, "Type: "+(file.type || "Unknown"), "Size: "+intelBytes(file.size),
    "Dimensions: "+dimensions, "Duration: "+duration,
    "Last modified: "+new Date(file.lastModified).toLocaleString(), "SHA-256: "+digest
  ].join("\n");
  intel("intelMeta").textContent = intelDetails;
});
intel("intelLens").addEventListener("click", () => window.open("https://lens.google.com/","_blank","noopener"));
intel("intelBing").addEventListener("click", () => window.open("https://www.bing.com/visualsearch","_blank","noopener"));
intel("intelCopy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(intelDetails); intel("intelMeta").textContent = intelDetails+"\n\nCopied."; }
  catch (_) { intel("intelMeta").textContent = intelDetails+"\n\nClipboard unavailable."; }
});
intel("intelAdd").addEventListener("click", () => {
  const platform=intel("intelPlatform").value, username=intel("intelUsername").value.trim();
  const rawUrl=intel("intelUrl").value.trim(), place=intel("intelPlace").value.trim();
  let parsed;
  try { parsed=new URL(rawUrl); } catch (_) { alert("Please enter a valid public post URL."); return; }
  if (!["http:","https:"].includes(parsed.protocol)) { alert("Only public HTTP/HTTPS links are allowed."); return; }
  const card=document.createElement("article"); card.className="photo-card";
  const heading=document.createElement("strong"); heading.textContent=platform;
  const user=document.createElement("p"); user.textContent="Visible username: "+(username || "Not shown");
  const location=document.createElement("p"); location.textContent="Publicly stated place: "+(place || "Not stated");
  const link=document.createElement("a"); link.href=parsed.href; link.target="_blank"; link.rel="noopener noreferrer"; link.textContent="Open public post";
  card.append(heading,user,location,link); intel("intelResults").prepend(card);
  intel("intelUsername").value=""; intel("intelUrl").value=""; intel("intelPlace").value="";
});


// Public CCTV directory: user-entered public source records only; no network scanning or feed access.
(() => {
  const ids = ["cctvName","cctvArea","cctvSource","cctvStatus","cctvAdd","cctvClear","cctvEntries","cctvTotal","cctvActive","cctvOffline","cctvUnknown","cctvNote"];
  if (!ids.every(id => document.getElementById(id))) return;
  const el = id => document.getElementById(id);
  const key = "deadtimer-public-cctv-directory-v1";
  let records = [];
  try { records = JSON.parse(localStorage.getItem(key) || "[]"); if (!Array.isArray(records)) records = []; } catch (_) { records = []; }
  const save = () => { try { localStorage.setItem(key, JSON.stringify(records)); el("cctvNote").textContent = "Saved in this browser only. Counts cover listed public sources, not all CCTV cameras."; } catch (_) { el("cctvNote").textContent = "Browser storage unavailable; this list may not persist."; } };
  const render = () => {
    el("cctvTotal").textContent = records.length;
    el("cctvActive").textContent = records.filter(x => x.status === "active").length;
    el("cctvOffline").textContent = records.filter(x => x.status === "offline").length;
    el("cctvUnknown").textContent = records.filter(x => x.status === "unknown").length;
    const root = el("cctvEntries"); root.replaceChildren();
    if (!records.length) { root.textContent = "No entries yet."; return; }
    records.forEach((item, index) => {
      const card = document.createElement("article"); card.className = "session";
      const title = document.createElement("strong"); title.textContent = item.name;
      const details = document.createElement("p"); details.textContent = item.area + " · Status: " + item.status.toUpperCase() + " · Added: " + new Date(item.addedAt).toLocaleString();
      const link = document.createElement("a"); link.href = item.source; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "Open public source";
      const remove = document.createElement("button"); remove.className = "secondary"; remove.textContent = "Remove"; remove.onclick = () => { records.splice(index,1); save(); render(); };
      card.append(title, details, link, remove); root.append(card);
    });
  };
  el("cctvAdd").onclick = () => {
    const name = el("cctvName").value.trim(), area = el("cctvArea").value.trim(), raw = el("cctvSource").value.trim(), status = el("cctvStatus").value;
    let url; try { url = new URL(raw); } catch (_) { el("cctvNote").textContent = "Enter a valid public source URL."; return; }
    if (!name || !area || !["http:","https:"].includes(url.protocol)) { el("cctvNote").textContent = "Name, area, and a public HTTP/HTTPS source are required."; return; }
    records.unshift({ name, area, source: url.href, status, addedAt: Date.now() });
    ["cctvName","cctvArea","cctvSource"].forEach(id => el(id).value = ""); save(); render();
  };
  el("cctvClear").onclick = () => { if (!confirm("Clear all public CCTV entries saved in this browser?")) return; records = []; save(); render(); };
  render();
})();
