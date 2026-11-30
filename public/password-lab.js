"use strict";
const socket=io({reconnection:true,reconnectionAttempts:Infinity});
const $=id=>document.getElementById(id);
let adminPassword="",authenticated=false,generated="";
$("login").onclick=()=>{adminPassword=$("adminPassword").value;if(!adminPassword){$("loginMsg").textContent="Enter the admin password.";return;}socket.emit("admin:auth",adminPassword);};
$("adminPassword").addEventListener("keydown",e=>{if(e.key==="Enter")$("login").click();});
socket.on("connect",()=>{authenticated=false;if(adminPassword){$("loginMsg").textContent="Reconnecting…";socket.emit("admin:auth",adminPassword);}});
socket.on("admin:ready",()=>{$("loginPanel").hidden=true;$("labApp").hidden=false;authenticated=true;$("loginMsg").textContent="";});
socket.on("admin:error",m=>{authenticated=false;$("loginMsg").textContent=String(m||"Authentication failed.");});
$("logout").onclick=()=>{socket.emit("admin:logout");adminPassword="";authenticated=false;$("labApp").hidden=true;$("loginPanel").hidden=false;$("adminPassword").value="";$("loginMsg").textContent="Logged out.";};
$("showPassword").onchange=()=>{$("candidate").type=$("showPassword").checked?"text":"password";};
const common=new Set(["password","password123","123456","123456789","qwerty","qwerty123","admin","letmein","welcome","iloveyou","india123","admin123","abc123","111111","000000"]);
function inspect(p){
 const tips=[];if(!p)return {score:0,label:"No password entered",tips:["Enter a password you own to check it locally."]};
 let score=0;const classes=[/[a-z]/.test(p),/[A-Z]/.test(p),/[0-9]/.test(p),/[^A-Za-z0-9]/.test(p)].filter(Boolean).length;
 if(p.length>=12)score+=2;else if(p.length>=8)score+=1;else tips.push("Use at least 12 characters; 16 or more is better.");
 if(classes>=3)score+=2;else tips.push("Mix uppercase, lowercase, numbers, and symbols where practical.");
 if(p.length>=16)score+=1;
 if(!/(.)\1{2,}/.test(p))score+=1;else tips.push("Avoid repeating the same character several times.");
 if(!/1234|abcd|qwerty|password|letmein|admin/i.test(p))score+=1;else tips.push("Avoid common words and predictable keyboard or number sequences.");
 if(common.has(p.toLowerCase())){score=0;tips.unshift("This matches a commonly used weak password. Change it.");}
 if(/20\d\d|19\d\d/.test(p))tips.push("Avoid years, birthdays, names, and other personal details.");
 if(!tips.length)tips.push("Good structure. Keep it unique and enable two-factor authentication.");
 const label=score<=2?"Weak":score<=4?"Fair":score<=5?"Good":"Strong";
 return {score,label,tips};
}
$("candidate").addEventListener("input",()=>{const r=inspect($("candidate").value);$("strength").textContent=r.label;$("scoreInfo").textContent=$("candidate").value?("Local estimate: "+r.score+"/7. This is a basic heuristic, not a guarantee against cracking."):"Your result will appear here.";$("meterFill").style.width=(r.score/7*100)+"%";$("meterFill").style.background=r.score<=2?"#fb7185":r.score<=4?"#fbbf24":"#34d399";$("tips").replaceChildren(...r.tips.map(t=>{const li=document.createElement("li");li.textContent=t;return li;}));});
function randomPassword(n){const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-_+";const bytes=new Uint32Array(n);crypto.getRandomValues(bytes);return Array.from(bytes,b=>alphabet[b%alphabet.length]).join("");}
$("generate").onclick=()=>{try{generated=randomPassword(Number($("length").value));$("generated").textContent=generated;$("copyGenerated").disabled=false;$("generatorMsg").textContent="Generated locally. Copy it into your password manager."; }catch(e){$("generatorMsg").textContent="Secure random generation is unavailable in this browser context."; }};
$("copyGenerated").onclick=async()=>{if(!generated)return;try{await navigator.clipboard.writeText(generated);$("generatorMsg").textContent="Copied. Save it in your password manager."; }catch(e){$("generatorMsg").textContent="Clipboard permission denied. Select and copy the generated text manually."; }};
const advice={
 "Instagram":"Use a unique password, enable two-factor authentication in Accounts Center, review Login activity and remove unknown sessions. Never share login codes.",
 "Facebook":"Use a unique password, enable two-factor authentication, review Where you're logged in and run Security Checkup.",
 "Google / Gmail":"Use a passkey or unique password, enable 2-Step Verification, review Security Checkup and signed-in devices.",
 "WhatsApp":"Enable two-step verification with an email address, add an account passkey if offered, and never share the 6-digit registration code.",
 "X":"Use a unique password, enable two-factor authentication, review active sessions and revoke unknown connected apps.",
 "TikTok":"Enable 2-step verification, review Manage devices and security alerts, and remove devices you do not recognize.",
 "Other platform":"Use the platform's official security settings, enable MFA/passkeys, review active sessions, and use its official recovery page if needed."
};
Object.keys(advice).forEach(name=>{const b=document.createElement("button");b.className="pass-platform";b.textContent=name;b.onclick=()=>{$("platformAdvice").textContent=advice[name];document.querySelectorAll(".pass-platform").forEach(x=>x.classList.toggle("selected",x===b));};$("platforms").append(b);});

// Offline-only dictionary audit. This list is deliberately small and runs only
// against the password typed by the authenticated admin in this browser.
const demoGuesses=[
"123456","123456789","12345678","12345","1234567","password","password1","password123","1234567890",
"qwerty","qwerty123","qwertyuiop","abc123","111111","000000","123123","654321"," iloveyou".trim(),
"admin","admin123","administrator","root","letmein","welcome","monkey","dragon","master","login",
"passw0rd","p@ssword","p@ssw0rd","pass@123","india123","india@123","bharat123","iloveyou1",
"football","cricket","sunshine","princess","freedom","whatever","trustno1","hello123","test123",
"guest","changeme","secret","default","welcome123","computer","qazwsx","1q2w3e4r","zaq12wsx",
"asdfgh","asdf1234","zxcvbnm","qwe123","abc@123","Password@123","Admin@123","India@123",
"Freefire123","freefire@123","D3adTimer","D3adtimer123","Summer2026","January2026","iloveindia"
];
let stopGuessing=false;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
$("stopGuessAudit").onclick=()=>{stopGuessing=true;$("stopGuessAudit").disabled=true;$("guessProgressText").textContent="Simulation stopped by you.";};
$("runGuessAudit").onclick=async()=>{
 const p=$("candidate").value;
 if(!p){$("guessResult").textContent="Pehle upar apna khud ka test password enter karein. Check isi browser mein chalega.";return;}
 stopGuessing=false;
 $("runGuessAudit").disabled=true;$("stopGuessAudit").disabled=false;
 $("guessResult").textContent="Starting local dictionary simulation…";
 $("guessProgressFill").style.width="0%";
 const lower=p.toLowerCase();
 const flags=[];
 if(/^(.)\\1+$/.test(p))flags.push("same character repeated");
 if(/1234|12345|123456|0000|1111|abcd|qwerty|asdf/i.test(p))flags.push("common sequence / keyboard pattern");
 if(/(19|20)\\d{2}/.test(p))flags.push("year-like number");
 if(/(password|admin|welcome|india|freefire|cricket|football)/i.test(p))flags.push("common word");
 if(/^[a-z]+[0-9]{1,4}$/i.test(p))flags.push("word followed by a short number");
 let hit=-1,checked=0;
 for(let i=0;i<demoGuesses.length;i++){
   if(stopGuessing)break;
   checked=i+1;
   $("guessProgressFill").style.width=(checked/demoGuesses.length*100)+"%";
   $("guessProgressText").textContent="Trying demo guess "+checked+" / "+demoGuesses.length+" · "+demoGuesses[i];
   await sleep(24);
   if(demoGuesses[i].toLowerCase()===lower){hit=i;break;}
 }
 const out=document.createElement("div");
 if(stopGuessing){
   const h=document.createElement("strong");h.textContent="Simulation stopped";
   const detail=document.createElement("p");detail.textContent=checked+" sample guesses checked. No network requests were made.";
   out.append(h,detail);
 }else if(hit>=0){
   const h=document.createElement("strong");h.textContent="⚠️ Match found in the offline demo dictionary";
   const detail=document.createElement("p");detail.textContent="The demo matched your test password on guess "+(hit+1)+" after "+checked+" attempts. Do not reuse this password; change it anywhere you use it.";
   out.append(h,detail);
 }else{
   const h=document.createElement("strong");h.textContent=flags.length?"⚠️ Predictable pattern detected":"No exact match in the demo dictionary";
   const detail=document.createElement("p");detail.textContent=flags.length?"Patterns noticed: "+flags.join(", ")+". This indicates guessability risk even without an exact dictionary match.":"All "+checked+" sample guesses were checked without a match. This small demo cannot prove a password is safe.";
   out.append(h,detail);
 }
 const foot=document.createElement("p");foot.textContent="Offline simulation only · "+checked+" sample guesses checked · no login attempts · no network requests · password is not uploaded.";
 out.append(foot);
 $("guessResult").replaceChildren(out);
 $("guessProgressText").textContent=(stopGuessing?"Stopped":"Finished")+" · "+checked+" / "+demoGuesses.length+" guesses checked";
 $("runGuessAudit").disabled=false;$("stopGuessAudit").disabled=true;
};