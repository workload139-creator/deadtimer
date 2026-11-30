"use strict";
const $=id=>document.getElementById(id);
let adminSecret="";
$("serverLoginBtn").onclick=()=>{const value=$("serverAdminPassword").value;if(!value){$("serverLoginMsg").textContent="Enter the admin password.";return;}adminSecret=value;$("serverLoginMsg").textContent="Connected locally. Run a test request to verify the server."; $("serverLogin").hidden=true;$("serverLab").hidden=false;};
$("serverAdminPassword").addEventListener("keydown",e=>{if(e.key==="Enter")$("serverLoginBtn").click();});
$("serverShowPassword").onchange=()=>{$("serverTestPassword").type=$("serverShowPassword").checked?"text":"password";};
$("serverRun").onclick=async()=>{
 const testPassword=$("serverTestPassword").value;
 if(!adminSecret){$("serverStatus").textContent="Admin authentication is required.";return;}
 if(!testPassword){$("serverStatus").textContent="Enter a fake test password first.";return;}
 $("serverRun").disabled=true;$("serverStatus").textContent="Sending HTTPS request to the main server…";
 $("serverResult").textContent="Waiting for server response…";
 try{
  const response=await fetch("/api/password-lab/guess-demo",{method:"POST",headers:{"Content-Type":"application/json","x-admin-password":adminSecret},body:JSON.stringify({testPassword})});
  const data=await response.json();$("serverJson").textContent=JSON.stringify(data,null,2);
  if(!response.ok)throw new Error(data.error||"Server request failed.");
  const title=document.createElement("strong");
  title.textContent=data.matched?"⚠️ Demo dictionary match found":"No exact match in demo dictionary";
  const detail=document.createElement("p");
  detail.textContent=data.matched?"Matched on demo guess "+data.guessNumber+" of "+data.dictionarySize+".":"Server checked "+data.guessesChecked+" demo guesses without an exact match.";
  const patterns=document.createElement("p");patterns.textContent=data.patterns.length?"Patterns: "+data.patterns.join(", "):"No simple predictable pattern detected.";
  const note=document.createElement("p");note.textContent=data.note;
  $("serverResult").replaceChildren(title,detail,patterns,note);
  $("serverStatus").textContent="Server responded successfully · HTTP "+response.status;
 }catch(error){$("serverStatus").textContent="Request error: "+error.message;$("serverResult").textContent="Could not get a successful response from the main server.";}
 finally{$("serverRun").disabled=false;}
};
$("serverLogout").onclick=()=>{adminSecret="";$("serverAdminPassword").value="";$("serverTestPassword").value="";$("serverLab").hidden=true;$("serverLogin").hidden=false;$("serverLoginMsg").textContent="Disconnected.";};
