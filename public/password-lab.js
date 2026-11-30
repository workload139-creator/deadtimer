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

const demoGuesses=["password","password123","123456","123456789","qwerty","qwerty123","admin","admin123","letmein","welcome","iloveyou","india123","abc123","111111","000000","guest","test123","pass@123","india@123","freefire123"];
$("runGuessAudit").onclick=()=>{const p=$("candidate").value;if(!p){$("guessResult").textContent="Pehle upar apna test password enter karein. Yeh check sirf isi browser mein hota hai.";return;}const lower=p.toLowerCase();let match=demoGuesses.find(x=>x===lower);let reason=match?"Exact match: this password is in the built-in common-password demo list.":"";if(!match&&/(123|1234|12345|qwerty|password|admin|welcome)/i.test(p)){match="predictable pattern";reason="This password contains a common word or predictable sequence."; }if(!match&&/(.)\\1{2,}/.test(p)){match="repeated characters";reason="Repeated characters make the password more predictable."; }if(match){$("guessResult").textContent="⚠️ Weak / guessable pattern detected — "+reason+" Change it to a unique passphrase of 16+ characters."; }else{$("guessResult").textContent="No match in this small demo list. This is NOT proof that the password is unguessable; use a unique 16+ character password and enable MFA."; }};
