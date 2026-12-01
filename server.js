const express = require("express");
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 2e6 });
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
// Reusable invite URL: participants receive their own server-side session IDs on join.
const sessions = new Map();
const PERMANENT_INVITE_ID = "0f54939428a80332658dc7a68adfc15810db";
let activeAdminId = null;

app.use(express.json({ limit: "900kb" }));
app.use(express.static("public", {
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    // Never serve stale dashboard HTML after a deploy; API responses are also no-store.
    if (filePath.endsWith(".html")) {
      res.setHeader("Cache-Control", "no-store, max-age=0, must-revalidate");
    } else {
      // Static images, stylesheets and scripts rarely change; avoid needless re-downloads.
      res.setHeader("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
    }
  }
}));
app.get("/wingo-panel", (_req, res) => res.sendFile(__dirname + "/public/wingo-panel.html"));

// DeadTimer's own SQLite database. Render Free storage is ephemeral; mount a disk for durability.
const databasePath = process.env.DEADTIMER_DB_PATH || path.join(__dirname, "data", "deadtimer.sqlite");
fs.mkdirSync(path.dirname(databasePath), { recursive: true });
const wingoDb = new DatabaseSync(databasePath);
wingoDb.exec(`
  CREATE TABLE IF NOT EXISTS wingo_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, pair_key TEXT NOT NULL, timer TEXT NOT NULL DEFAULT '30S',
    period TEXT NOT NULL, number INTEGER NOT NULL CHECK(number BETWEEN 0 AND 9),
    color TEXT NOT NULL, size TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'unknown',
    captured_at INTEGER NOT NULL, UNIQUE(pair_key,timer,period)
  );
  CREATE INDEX IF NOT EXISTS idx_wingo_history_key_time ON wingo_history(pair_key,timer,captured_at DESC);
`);
function dbRun(sql,params=[]) { return wingoDb.prepare(sql).run(...params); }
function dbAll(sql,params=[]) { return wingoDb.prepare(sql).all(...params); }

/* Consent-based Aviator OCR companion bridge. Only parsed multipliers are stored in memory. */
const aviatorReaders = new Map();
const aviatorChannels = new Map();
function validAviatorKey(value) { return typeof value === "string" && /^[a-f0-9]{32}$/.test(value); }
app.post("/api/aviator/reader/create", (req,res) => {
  const key = typeof req.body?.key === "string" ? req.body.key.toLowerCase() : "";
  if (!validAviatorKey(key)) return res.status(400).json({error:"A valid 32-character pairing key is required."});
  if (!aviatorReaders.has(key)) aviatorReaders.set(key,{createdAt:Date.now(),lastSeenAt:null});
  res.set("Cache-Control","no-store"); res.json({ok:true});
});
app.post("/api/aviator/reader/result", (req,res) => {
  const key=req.get("x-aviator-key");
  if (!validAviatorKey(key) || !aviatorReaders.has(key)) return res.status(401).json({error:"Unknown pairing key. Generate a new key in the Aviator panel."});
  const value=Number(req.body?.value), capturedAt=Number(req.body?.capturedAt);
  if (!Number.isFinite(value) || value<1 || value>100000) return res.status(400).json({error:"Multiplier must be between 1.00x and 100000x."});
  const channel=aviatorChannels.get(key)||{results:[],updatedAt:Date.now()};
  const rounded=Number(value.toFixed(2));
  const last=channel.results[0];
  if (last && last.value===rounded && Date.now()-last.receivedAt<20000) return res.json({ok:true,duplicate:true});
  const item={id:crypto.randomBytes(8).toString("hex"),value:rounded,capturedAt:Number.isFinite(capturedAt)?capturedAt:Date.now(),receivedAt:Date.now(),source:"android-ocr"};
  channel.results.unshift(item); channel.results=channel.results.slice(0,300); channel.updatedAt=Date.now();
  aviatorChannels.set(key,channel);
  aviatorReaders.get(key).lastSeenAt=Date.now();
  res.set("Cache-Control","no-store");res.json({ok:true,accepted:true,result:item});
});
app.get("/api/aviator/reader/results",(req,res)=>{
  const key=String(req.query.key||"");
  if(!validAviatorKey(key)||!aviatorReaders.has(key)) return res.status(401).json({error:"Invalid pairing key."});
  const channel=aviatorChannels.get(key)||{results:[],updatedAt:null};
  const reader=aviatorReaders.get(key);
  res.set("Cache-Control","no-store");
  res.json({ok:true,results:channel.results,updatedAt:channel.updatedAt,lastSeenAt:reader.lastSeenAt});
});


/* WinGo screen-reader bridge. A user-generated pairing key scopes temporary OCR results.
   The Android companion sends only parsed round values, never screenshots or full screen video. */
const wingoChannels = new Map();
const wingoReaderStatus = new Map();
function touchWingo(key, field) { const x=wingoReaderStatus.get(key)||{}; x.lastSeen=Date.now(); x[field]=x.lastSeen; wingoReaderStatus.set(key,x); }
function validWingoKey(value) { return typeof value === "string" && /^[a-f0-9]{32}$/.test(value); }
app.post("/api/wingo/result", async (req,res) => {
  const key = req.get("x-wingo-key");
  if (!validWingoKey(key)) return res.status(401).json({ error:"Invalid pairing key." });
  const { period, number, color, size, capturedAt } = req.body || {};
  const timer = VALID_WINGO_TIMERS.has(req.body?.timer) ? req.body.timer : "30S";
  if (!Number.isInteger(number) || number < 0 || number > 9 ||
      !["RED","GREEN","VIOLET"].includes(color) || !["BIG","SMALL"].includes(size)) {
    return res.status(400).json({ error:"A valid parsed result is required." });
  }
  const now = Date.now();
  touchWingo(key, "lastResultAt");
  const channel = wingoChannels.get(key) || { results:[], updatedAt:now };
  const round = { period: typeof period === "string" ? period.slice(0,40) : "", number, color, size, timer,
    capturedAt: Number.isFinite(capturedAt) ? capturedAt : now };
  try {
    if(round.period) await dbRun("INSERT OR IGNORE INTO wingo_history(pair_key,timer,period,number,color,size,source,captured_at) VALUES(?,?,?,?,?,?,?,?)",
      [key,timer,round.period,number,color,size,"android-ocr",round.capturedAt]);
  } catch(error) { console.error("WinGo reader SQLite save failed:",error); }

  if (!channel.results.some(x => (round.period && x.period === round.period) || (!round.period && x.number===round.number && x.capturedAt===round.capturedAt))) {
    channel.results.unshift(round);
    channel.results = channel.results.slice(0,100);
  }
  channel.updatedAt = now;
  wingoChannels.set(key,channel);
  res.set("Cache-Control","no-store");
  res.json({ ok:true, accepted:true, results:channel.results.length });
});

// WinGo history API backed by the site's SQLite database.
app.post("/api/wingo/history", async (req,res) => {
  const key=req.get("x-wingo-key");
  if(!validWingoKey(key)) return res.status(401).json({error:"Invalid pairing key."});
  const timer=VALID_WINGO_TIMERS.has(req.body?.timer)?req.body.timer:"30S";
  const results=Array.isArray(req.body?.results)?req.body.results.slice(0,1000):[];
  try {
    let saved=0;
    for(const x of results) {
      const period=typeof x?.period==="string"?x.period.slice(0,40):"";
      const number=Number(x?.number), color=String(x?.color||"").toUpperCase(), size=String(x?.size||"").toUpperCase();
      if(!period||!Number.isInteger(number)||number<0||number>9||!["RED","GREEN","VIOLET"].includes(color)||!["BIG","SMALL"].includes(size)) continue;
      const capturedAt=Number.isFinite(Number(x.capturedAt))?Number(x.capturedAt):Date.now();
      const source=typeof x.source==="string"?x.source.slice(0,80):"external-feed";
      const result=await dbRun("INSERT OR IGNORE INTO wingo_history(pair_key,timer,period,number,color,size,source,captured_at) VALUES(?,?,?,?,?,?,?,?)",[key,timer,period,number,color,size,source,capturedAt]);
      saved+=result.changes;
    }
    res.set("Cache-Control","no-store");res.json({ok:true,saved});
  } catch(error) { console.error("WinGo SQLite save failed:",error);res.status(500).json({error:"Database save failed."}); }
});
app.get("/api/wingo/history", async (req,res) => {
  const key=String(req.query.key||"");
  if(!validWingoKey(key)) return res.status(400).json({error:"Invalid pairing key."});
  const timer=VALID_WINGO_TIMERS.has(String(req.query.timer||"").toUpperCase())?String(req.query.timer).toUpperCase():"30S";
  try {
    const results=await dbAll("SELECT period,number,color,size,source,captured_at AS capturedAt FROM wingo_history WHERE pair_key=? AND timer=? ORDER BY period DESC,id DESC LIMIT 500",[key,timer]);
    res.set("Cache-Control","no-store");res.json({ok:true,count:results.length,results});
  } catch(error) { console.error("WinGo SQLite read failed:",error);res.status(500).json({error:"Database read failed."}); }
});

// Public upstream WinGo history adapter. This is a candidate provider feed, not proof it is DhaniWin's own backend.
const wingoSourceCache = new Map();
const WINGO_SOURCE_CODES = { "30S":"WinGo_30S", "1M":"WinGo_1M", "3M":"WinGo_3M", "5M":"WinGo_5M" };
function classifyWingoNumber(number) {
  return { color: (number === 0 || number === 5) ? "VIOLET" : (number % 2 ? "GREEN" : "RED"),
    size: number >= 5 ? "BIG" : "SMALL" };
}
app.get("/api/wingo/source", async (req,res) => {
  const timer=String(req.query.timer||"30S").toUpperCase();
  const game=WINGO_SOURCE_CODES[timer];
  if(!game) return res.status(400).json({ok:false,error:"Unsupported WinGo interval."});
  const cached=wingoSourceCache.get(timer);
  if(cached && Date.now()-cached.fetchedAt<5000) {
    res.set("Cache-Control","no-store");
    return res.json({...cached,cacheHit:true});
  }
  try {
    // Fetch several history pages in small batches. The upstream endpoint is
    // currently returning only 10 rows from page 1, which is not enough to warm
    // the 30+ result prediction models. Keep concurrency low to avoid throttling.
    const pageNumbers=Array.from({length:10},(_,i)=>i+1);
    const pageResults=[];
    for(let i=0;i<pageNumbers.length;i+=2){
      const batch=pageNumbers.slice(i,i+2);
      const settled=await Promise.allSettled(batch.map(async pageNo=>{
        const url="https://draw.ar-lottery01.com/WinGo/"+game+"/GetHistoryIssuePage.json?pageNo="+pageNo+"&pageSize=100&_="+Date.now();
        const upstream=await fetch(url,{
          headers:{
            "Accept":"application/json, text/plain, */*",
            "Accept-Language":"en-US,en;q=0.9",
            "Origin":"https://draw.ar-lottery01.com",
            "Referer":"https://draw.ar-lottery01.com/",
            "User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36"
          },
          signal:AbortSignal.timeout(4500)
        });
        if(!upstream.ok) throw new Error("Page "+pageNo+" HTTP "+upstream.status);
        const payload=await upstream.json();
        const rows=payload?.data?.list;
        if(!Array.isArray(rows)) throw new Error("Page "+pageNo+" returned unexpected history format.");
        return {pageNo,list:rows};
      }));
      settled.forEach((item,index)=>{
        if(item.status==="fulfilled")pageResults.push(item.value);
        else console.warn("[wingo-source] page failed",batch[index],item.reason?.message||item.reason);
      });
    }
    const goodPages=pageResults.filter(x=>x.list.length>0);
    if(!goodPages.length) throw new Error("Provider returned no history rows from the requested pages.");
    const list=goodPages.flatMap(x=>x.list);
    const partialPages=pageNumbers.length-goodPages.length;
    const uniqueByPeriod=new Map();
    list.forEach(item=>{
      const period=String(item?.issueNumber||"").trim();
      const raw=String(item?.number??"").trim();
      if(!/^\d{6,30}$/.test(period) || !/^\d$/.test(raw) || uniqueByPeriod.has(period)) return;
      const number=Number(raw), mapped=classifyWingoNumber(number);
      uniqueByPeriod.set(period,{period,number,...mapped,sourceColor:String(item?.color||""),capturedAt:Date.now()});
    });
    const results=[...uniqueByPeriod.values()].sort((a,b)=>b.period.localeCompare(a.period));
    if(!results.length) throw new Error("No valid settled rounds in upstream response.");
    const out={ok:true,source:"draw.ar-lottery01.com",game:timer,verifiedAgainstDhaniWin:false,fetchedAt:Date.now(),count:results.length,pagesFetched:goodPages.length,partialPages,latest:results[0],results};
    wingoSourceCache.set(timer,out);
    console.info("[wingo-source] fresh history",timer,"records:",results.length,"pages:",goodPages.length,"latest:",results[0]?.period||"—");
    res.set("Cache-Control","no-store");
    res.json(out);
  } catch(error) {
    const stale=wingoSourceCache.get(timer);
    console.warn("[wingo-source] provider fetch failed",timer,error.message||error);
    res.set("Cache-Control","no-store");
    res.status(502).json({ok:false,source:"draw.ar-lottery01.com",game:timer,error:error.message||"Upstream source unavailable.",staleAvailable:!!stale,lastGoodFetchedAt:stale?.fetchedAt||null});
  }
});
app.get("/api/wingo/results", (req,res) => {
  const key = String(req.query.key || "");
  if (!validWingoKey(key)) return res.status(400).json({ error:"Pair the Android reader with the 32-character key shown in your panel." });
  const timer=VALID_WINGO_TIMERS.has(String(req.query.timer||"30S").toUpperCase())?String(req.query.timer||"30S").toUpperCase():"30S";
  const channel = wingoChannels.get(key);
  const results=channel ? channel.results.filter(x=>(x.timer||"30S")===timer) : [];
  res.set("Cache-Control","no-store");
  res.json({ results, updatedAt:channel ? channel.updatedAt : null });
});
// Temporary, pairing-key protected live screen preview. Frames expire after 8 seconds.
const wingoLiveFrames = new Map();
app.post("/api/wingo/frame", (req,res) => {
  const key=req.get("x-wingo-key");
  if(!validWingoKey(key)) return res.status(401).json({error:"Invalid pairing key."});
  const frame=req.body?.frame;
  if(typeof frame!=="string" || !frame.startsWith("data:image/jpeg;base64,") || frame.length>700000)
    return res.status(400).json({error:"A small JPEG screen frame is required."});
  wingoLiveFrames.set(key,{frame,receivedAt:Date.now()});
  touchWingo(key, "lastFrameAt");
  res.set("Cache-Control","no-store");res.json({ok:true,receivedAt:Date.now()});
});
app.get("/api/wingo/frame",(req,res)=>{
  const key=String(req.query.key||"");
  if(!validWingoKey(key)) return res.status(400).json({error:"Invalid pairing key."});
  const item=wingoLiveFrames.get(key);
  const fresh=item && Date.now()-item.receivedAt<=8000 ? item : null;
  if(!fresh) wingoLiveFrames.delete(key);
  res.set("Cache-Control","no-store");res.json({frame:fresh?.frame||null,receivedAt:fresh?.receivedAt||null});
});
// Latest OCR-read live countdown, isolated by pairing key and game interval.
const wingoLiveTimers = new Map();
const VALID_WINGO_TIMERS = new Set(["30S","1M","3M","5M"]);
app.post("/api/wingo/live", (req,res) => {
  const key=req.get("x-wingo-key");
  if(!validWingoKey(key)) return res.status(401).json({error:"Invalid pairing key."});
  const {timer,secondsRemaining,period,capturedAt}=req.body||{};
  if(!VALID_WINGO_TIMERS.has(timer)||!Number.isInteger(secondsRemaining)||secondsRemaining<0||secondsRemaining>3600)
    return res.status(400).json({error:"A valid timer reading is required."});
  const channels=wingoLiveTimers.get(key)||{};
  channels[timer]={timer,secondsRemaining,period:typeof period==="string"?period.slice(0,40):"",capturedAt:Number.isFinite(capturedAt)?capturedAt:Date.now()};
  touchWingo(key, "lastTimerAt");
  wingoLiveTimers.set(key,channels);
  res.set("Cache-Control","no-store");res.json({ok:true,accepted:true});
});
app.get("/api/wingo/live",(req,res)=>{
  const key=String(req.query.key||"");const timer=String(req.query.timer||"");
  if(!validWingoKey(key)) return res.status(400).json({error:"Invalid pairing key."});
  const snapshot=wingoLiveTimers.get(key)?.[timer]||null;
  res.set("Cache-Control","no-store");res.json({snapshot});
});
app.get("/api/wingo/status",(req,res)=>{
  const key=String(req.query.key||"");
  if(!validWingoKey(key)) return res.status(400).json({error:"Invalid pairing key."});
  const x=wingoReaderStatus.get(key)||{};
  const now=Date.now();
  const age=t=>Number.isFinite(t)?Math.max(0,now-t):null;
  res.set("Cache-Control","no-store");
  res.json({lastSeenAt:x.lastSeen||null,lastSeenAgeMs:age(x.lastSeen),lastFrameAt:x.lastFrameAt||null,lastFrameAgeMs:age(x.lastFrameAt),lastTimerAt:x.lastTimerAt||null,lastTimerAgeMs:age(x.lastTimerAt),lastResultAt:x.lastResultAt||null,lastResultAgeMs:age(x.lastResultAt),resultsCount:wingoChannels.get(key)?.results?.length||0});
});
app.delete("/api/wingo/results", (req,res) => {
  const key = req.get("x-wingo-key");
  if (!validWingoKey(key)) return res.status(401).json({ error:"Invalid pairing key." });
  wingoChannels.delete(key);
  res.json({ ok:true });
});

/* Consent-based, temporary IP sharing. Data stays in memory and expires automatically. */
app.set("trust proxy", 1);
const ipShareInvites = new Map();
const ipShareResults = new Map();
function cleanIp(value) { return String(value || "").replace(/^::ffff:/i, "").split(",")[0].trim().slice(0, 64); }
function validInvite(token) { const item = ipShareInvites.get(token); return item && item.expiresAt > Date.now() ? item : null; }
app.post("/api/ip-share/invite", (req,res) => {
  if (!ADMIN_PASSWORD || !safeEqual(req.get("x-admin-password"), ADMIN_PASSWORD)) return res.status(401).json({error:"Admin authentication required."});
  const token = crypto.randomBytes(18).toString("hex");
  const invite = { token, createdAt: Date.now(), expiresAt: Date.now() + 30*60*1000 };
  ipShareInvites.set(token, invite);
  res.set("Cache-Control","no-store");
  res.json({ url: "https://deadtimer.onrender.com/ip-share.html?token=" + token, expiresAt: invite.expiresAt });
});
app.get("/api/ip-share/results", (req,res) => {
  if (!ADMIN_PASSWORD || !safeEqual(req.get("x-admin-password"), ADMIN_PASSWORD)) return res.status(401).json({error:"Admin authentication required."});
  for (const [token,item] of ipShareInvites) if (item.expiresAt <= Date.now()) { ipShareInvites.delete(token); ipShareResults.delete(token); }
  res.set("Cache-Control","no-store");
  res.json({ results: [...ipShareResults.values()] });
});
app.delete("/api/ip-share/invite/:token", (req,res) => {
  if (!ADMIN_PASSWORD || !safeEqual(req.get("x-admin-password"), ADMIN_PASSWORD)) return res.status(401).json({error:"Admin authentication required."});
  ipShareInvites.delete(req.params.token); ipShareResults.delete(req.params.token); res.json({ok:true});
});
app.post("/api/ip-share/:token/consent", (req,res) => {
  const invite = validInvite(req.params.token);
  if (!invite) return res.status(410).json({error:"यह लिंक expire या revoke हो चुका है।"});
  if (req.body?.consent !== true) return res.status(400).json({error:"स्पष्ट अनुमति जरूरी है।"});
  const ip = cleanIp(req.ip);
  const result = { token: invite.token, ip, version: ip.includes(":") ? "IPv6" : "IPv4", sharedAt: Date.now(), expiresAt: invite.expiresAt };
  ipShareResults.set(invite.token, result);
  res.set("Cache-Control","no-store");
  res.json({ok:true, message:"आपका public IP Admin के साथ साझा हुआ।", expiresAt: invite.expiresAt});
});
app.post("/api/ip-share/:token/stop", (req,res) => {
  ipShareResults.delete(req.params.token);
  res.json({ok:true});
});


/* DeadTimer Remote Access: short-lived pairing with explicit device-side approval.
   This phase provisions secure consent/pairing. Native Android/Windows agents are required
   before screen capture or input control can be enabled. */
const remoteInvites = new Map();
function remoteInvite(token) {
  const item = remoteInvites.get(token);
  if (!item || item.expiresAt <= Date.now()) { remoteInvites.delete(token); return null; }
  return item;
}
app.post("/api/remote/invite", (req,res) => {
  if (!ADMIN_PASSWORD || !safeEqual(req.get("x-admin-password"), ADMIN_PASSWORD)) return res.status(401).json({error:"Admin authentication required."});
  const platform = ["android","windows"].includes(req.body?.platform) ? req.body.platform : null;
  if (!platform) return res.status(400).json({error:"Choose Android or Windows."});
  const token = crypto.randomBytes(24).toString("hex");
  const item = { token, platform, createdAt: Date.now(), expiresAt: Date.now()+10*60*1000, status:"waiting", approvedAt:null, deviceName:null };
  remoteInvites.set(token,item);
  res.set("Cache-Control","no-store");
  res.json({ ok:true, platform, expiresAt:item.expiresAt, url:"https://deadtimer.onrender.com/remote-device.html?token="+token });
});
app.get("/api/remote/invites", (req,res) => {
  if (!ADMIN_PASSWORD || !safeEqual(req.get("x-admin-password"), ADMIN_PASSWORD)) return res.status(401).json({error:"Admin authentication required."});
  for (const [token,item] of remoteInvites) if(item.expiresAt<=Date.now()) remoteInvites.delete(token);
  res.set("Cache-Control","no-store");
  res.json({ invites:[...remoteInvites.values()].map(({token,platform,createdAt,expiresAt,status,approvedAt,deviceName})=>({token,platform,createdAt,expiresAt,status,approvedAt,deviceName})) });
});
app.post("/api/remote/:token/approve", (req,res) => {
  const item=remoteInvite(req.params.token);
  if(!item) return res.status(410).json({error:"Pairing link expired or revoked."});
  if(req.body?.consent!==true) return res.status(400).json({error:"Device owner approval is required."});
  const name=typeof req.body?.deviceName==="string"?req.body.deviceName.trim().slice(0,60):"Device";
  item.status="approved"; item.approvedAt=Date.now(); item.expiresAt=Date.now()+2*60*60*1000; item.deviceName=name||"Device";
  res.set("Cache-Control","no-store");
  res.json({ok:true,platform:item.platform,status:item.status,notice:"Pairing approved. A compatible native agent is still required for remote screen/input features."});
});
app.post("/api/remote/:token/revoke", (req,res) => {
  const item=remoteInvite(req.params.token);
  if(!item) return res.status(410).json({error:"Pairing already expired or revoked."});
  item.status="revoked"; io.to("remote:" + req.params.token).emit("remote:status",{status:"revoked"}); remoteInvites.delete(req.params.token);
  res.json({ok:true});
});
app.get("/remote-access.html", (_req,res)=>res.sendFile(__dirname+"/public/remote-access.html"));
app.get("/remote-device.html", (_req,res)=>res.sendFile(__dirname+"/public/remote-device.html"));

// Search OpenStreetMap public map features only. This is not an IP/network scanner.
let lastCctvSearchAt = 0;
app.post("/api/public-cctv/search", async (req, res) => {
  const password = req.get("x-admin-password");
  if (!ADMIN_PASSWORD || !safeEqual(password, ADMIN_PASSWORD)) return res.status(401).json({ error: "Admin authentication required." });
  const place = typeof req.body?.place === "string" ? req.body.place.trim().slice(0, 100) : "";
  const radius = Math.min(10000, Math.max(250, Number(req.body?.radius) || 1500));
  const suppliedLat = Number(req.body?.lat), suppliedLon = Number(req.body?.lon);
  const hasCoordinates = Number.isFinite(suppliedLat) && Number.isFinite(suppliedLon) && Math.abs(suppliedLat) <= 90 && Math.abs(suppliedLon) <= 180;
  if (!hasCoordinates && place.length < 3) return res.status(400).json({ error: "Use current location or enter a city/area name." });
  if (Date.now() - lastCctvSearchAt < 8000) return res.status(429).json({ error: "Please wait a few seconds before searching again." });
  lastCctvSearchAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);
  try {
    let lat, lon, resolvedPlace = place || "Your current location";
    if (hasCoordinates) {
      lat = suppliedLat; lon = suppliedLon;
      resolvedPlace = "Selected GPS location (" + lat.toFixed(5) + ", " + lon.toFixed(5) + ")";
    } else {
      const geoUrl = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=" + encodeURIComponent(place);
      const geoResponse = await fetch(geoUrl, { headers: { "User-Agent": "DeadTimerPublicCCTVDirectory/1.0 (public map lookup)" }, signal: controller.signal });
      if (!geoResponse.ok) throw new Error("Public map geocoder is temporarily unavailable.");
      const places = await geoResponse.json();
      if (!places.length) return res.status(404).json({ error: "That place was not found. Try a more specific city or area." });
      lat = Number(places[0].lat); lon = Number(places[0].lon);
      resolvedPlace = places[0].display_name || place;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("The map service returned an invalid location.");
    }
    // Search a wider set of public OSM camera/surveillance tags.
    // Query several independent Overpass mirrors and choose the most complete
    // successful response; Promise.any() could previously select an empty mirror.
    const query = '[out:json][timeout:25];(' +
      'nwr["man_made"="surveillance"](around:' + radius + ',' + lat + ',' + lon + ');' +
      'nwr["surveillance"="camera"](around:' + radius + ',' + lat + ',' + lon + ');' +
      'nwr["surveillance:type"="camera"](around:' + radius + ',' + lat + ',' + lon + ');' +
      'nwr["surveillance:type"="ALPR"](around:' + radius + ',' + lat + ',' + lon + ');' +
      'nwr["camera"="yes"](around:' + radius + ',' + lat + ',' + lon + ');' +
      'nwr["camera:type"](around:' + radius + ',' + lat + ',' + lon + ');' +
      'nwr["camera:mount"](around:' + radius + ',' + lat + ',' + lon + ');' +
      'nwr["highway"="speed_camera"](around:' + radius + ',' + lat + ',' + lon + ');' +
      ');out center tags;';
    const overpassEndpoints = [
      "https://overpass.private.coffee/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass.nchc.org.tw/api/interpreter",
      "https://ovp.dresel.systems/api-as/interpreter",
      "https://overpass-api.de/api/interpreter",
      "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
    ];
    const providerResults = await Promise.allSettled(overpassEndpoints.map(async endpoint => {
      const mapResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": "DeadTimerPublicCCTVDirectory/2.0 (OpenStreetMap public map lookup)"
        },
        body: "data=" + encodeURIComponent(query),
        signal: AbortSignal.timeout(12000)
      });
      if (!mapResponse.ok) throw new Error(new URL(endpoint).hostname + " HTTP " + mapResponse.status);
      const payload = await mapResponse.json();
      if (!payload || !Array.isArray(payload.elements)) throw new Error(new URL(endpoint).hostname + " invalid response");
      return { host: new URL(endpoint).hostname, elements: payload.elements };
    }));
    const successful = providerResults.filter(item => item.status === "fulfilled").map(item => item.value);
    if (!successful.length) {
      const errors = providerResults.filter(item => item.status === "rejected").map(item => item.reason?.message || "provider error");
      console.error("All CCTV map providers failed:", errors.join("; "));
      throw new Error("All public map providers are temporarily unavailable. Please retry in a minute.");
    }
    // Prefer the response with the most mapped features rather than the first
    // server that replies. De-duplication below removes overlap between records.
    successful.sort((a,b) => b.elements.length - a.elements.length);
    const data = { elements: successful[0].elements };
    const providerCount = successful.length;
    const providerUsed = successful[0].host;
    console.log("CCTV lookup:", providerUsed, "features:", data.elements.length, "successful providers:", providerCount);
    const elements = Array.isArray(data.elements) ? data.elements : [];
    const seenCameraIds = new Set();
    const cameras = elements.map(item => {
      const tags = item.tags || {};
      const center = item.center || item;
      const id = String(item.type) + "/" + item.id;
      if (seenCameraIds.has(id)) return null;
      seenCameraIds.add(id);
      const name = tags.name || tags.ref || tags.operator || tags["camera:mount"] || "Unnamed mapped camera";
      const cameraType = tags["surveillance:type"] || tags.surveillance || (tags.highway === "speed_camera" ? "speed camera" : "") || tags.man_made || tags["camera:type"] || "surveillance point";
      return { id, name, type: cameraType, operator: tags.operator || null, lat: Number(center.lat), lon: Number(center.lon), source: "https://www.openstreetmap.org/" + item.type + "/" + item.id, status: "unknown" };
    }).filter(item => item && Number.isFinite(item.lat) && Number.isFinite(item.lon));
    res.json({ place: resolvedPlace, center: { lat, lon }, radius, total: cameras.length, active: 0, offline: 0, unknown: cameras.length, statusNote: "Public map data does not report live camera connectivity. Active/offline status cannot be verified from this directory.", source: "OpenStreetMap / Overpass (" + providerUsed + "; " + providerCount + " providers responded)", providersChecked: overpassEndpoints.length, providersResponded: providerCount, checkedAt: new Date().toISOString(), cameras });
  } catch (error) {
    const message = error.name === "AbortError" ? "Public map search timed out. Try again later." : (error.message || "Public map search failed.");
    res.status(502).json({ error: message });
  } finally { clearTimeout(timeout); }
});

const serverGuessDictionary = [
  "123456","123456789","12345678","12345","1234567","password","password1","password123","1234567890",
  "qwerty","qwerty123","qwertyuiop","abc123","111111","000000","123123","654321","iloveyou",
  "admin","admin123","administrator","root","letmein","welcome","monkey","dragon","master","login",
  "passw0rd","p@ssword","p@ssw0rd","pass@123","india123","india@123","bharat123","iloveyou1",
  "football","cricket","sunshine","princess","freedom","whatever","trustno1","hello123","test123",
  "guest","changeme","secret","default","welcome123","computer","qazwsx","1q2w3e4r","zaq12wsx",
  "asdfgh","asdf1234","zxcvbnm","qwe123","abc@123","Password@123","Admin@123","India@123",
  "Freefire123","freefire@123","Summer2026","January2026"
];
let lastPasswordLabRequestAt = 0;
app.post("/api/password-lab/guess-demo", (req, res) => {
  const adminPassword = req.get("x-admin-password");
  if (!ADMIN_PASSWORD || !safeEqual(adminPassword, ADMIN_PASSWORD)) return res.status(401).json({ error: "Admin authentication required." });
  if (Date.now() - lastPasswordLabRequestAt < 1000) return res.status(429).json({ error: "Please wait before running another demo." });
  lastPasswordLabRequestAt = Date.now();
  const candidate = typeof req.body?.testPassword === "string" ? req.body.testPassword : "";
  if (!candidate || candidate.length > 128) return res.status(400).json({ error: "Enter a test password up to 128 characters." });
  const index = serverGuessDictionary.findIndex(value => value.toLowerCase() === candidate.toLowerCase());
  const patterns = [];
  if (/^(.)\1+$/.test(candidate)) patterns.push("Repeated character");
  if (/1234|12345|123456|0000|1111|abcd|qwerty|asdf/i.test(candidate)) patterns.push("Common sequence or keyboard pattern");
  if (/(19|20)\d{2}/.test(candidate)) patterns.push("Year-like number");
  if (/(password|admin|welcome|india|freefire|cricket|football)/i.test(candidate)) patterns.push("Common word");
  if (/^[a-z]+[0-9]{1,4}$/i.test(candidate)) patterns.push("Word followed by a short number");
  // Do not log or persist candidate. This endpoint only checks the supplied test string against a local demo list.
  res.set("Cache-Control", "no-store");
  res.json({
    ok: true,
    mode: "server-side-offline-demo",
    matched: index >= 0,
    guessNumber: index >= 0 ? index + 1 : null,
    guessesChecked: index >= 0 ? index + 1 : serverGuessDictionary.length,
    dictionarySize: serverGuessDictionary.length,
    patterns,
    message: index >= 0 ? "Match found in the server's offline demo dictionary." : "No exact match in the small server demo dictionary.",
    note: "Authorized offline test only. No third-party login attempts or external requests were made."
  });
});
app.get("/password-server-lab.html", (_req, res) => res.sendFile(__dirname + "/public/password-server-lab.html"));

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

  // Consent-based remote access relay. No shell, file-system, camera, or microphone commands.
  socket.on("remote:admin:watch", ({token} = {}) => {
    if (!socket.data.isAdmin || activeAdminId !== socket.id) return;
    const item = remoteInvite(token);
    if (!item || item.status !== "approved") return socket.emit("remote:error", "Device has not approved this pairing or the link expired.");
    socket.data.remoteToken = token;
    socket.join("remote:" + token);
    socket.emit("remote:status", {token, platform:item.platform, status:"watching", deviceName:item.deviceName});
    io.to("remote:" + token).emit("remote:admin-connected", {at:Date.now()});
  });
  socket.on("remote:device:join", ({token} = {}) => {
    const item = remoteInvite(token);
    if (!item || item.status !== "approved") return socket.emit("remote:error", "Pairing is not approved or has expired.");
    if (item.deviceSocket && item.deviceSocket !== socket.id) return socket.emit("remote:error", "Another device agent is already connected.");
    socket.data.remoteDeviceToken = token;
    item.deviceSocket = socket.id;
    socket.join("remote:" + token);
    socket.emit("remote:status", {token, platform:item.platform, status:"device-connected"});
    io.to("remote:" + token).emit("remote:status", {token, status:"device-connected"});
  });
  socket.on("remote:frame", data => {
    const token=socket.data.remoteDeviceToken, item=remoteInvite(token);
    if (!item || item.deviceSocket !== socket.id || typeof data !== "string" || !data.startsWith("data:image/jpeg") || data.length > 700000) return;
    io.to("remote:" + token).emit("remote:frame", data);
  });
  socket.on("remote:input", payload => {
    const token=socket.data.remoteToken, item=remoteInvite(token);
    if (!socket.data.isAdmin || activeAdminId !== socket.id || !item || item.status !== "approved") return;
    if (!payload || !["move","click","scroll","key"].includes(payload.type)) return;
    const safe = {type:payload.type};
    if (payload.type==="move" && Number.isFinite(payload.x) && Number.isFinite(payload.y)) { safe.x=Math.max(0,Math.min(1,payload.x)); safe.y=Math.max(0,Math.min(1,payload.y)); }
    else if (payload.type==="click" && ["left","right","middle"].includes(payload.button)) safe.button=payload.button;
    else if (payload.type==="scroll" && Number.isFinite(payload.delta)) safe.delta=Math.max(-5,Math.min(5,Math.round(payload.delta)));
    else if (payload.type==="key" && typeof payload.key==="string" && /^[a-zA-Z0-9_\-]{1,20}$/.test(payload.key)) safe.key=payload.key;
    else return;
    io.to("remote:" + token).emit("remote:input", safe);
  });
  socket.on("remote:device:stop", () => {
    const token=socket.data.remoteDeviceToken, item=remoteInvite(token);
    if (item) { item.status="stopped"; remoteInvites.delete(token); io.to("remote:"+token).emit("remote:status",{token,status:"stopped"}); }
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
    if (socket.data.remoteDeviceToken) { const item=remoteInvites.get(socket.data.remoteDeviceToken); if(item && item.deviceSocket===socket.id) item.deviceSocket=null; }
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
