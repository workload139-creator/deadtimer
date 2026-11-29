const socket = io();
const $ = id => document.getElementById(id);
const sessionId = location.pathname.split("/").pop();
let cameraStream = null, screenStream = null, frameTimer = null;
socket.emit("participant:join", sessionId);

$("allow").onclick = async () => {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: $("facing").value }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    $("preview").srcObject = cameraStream; $("capture").disabled = false; $("stopCamera").disabled = false; $("allow").disabled = true;
    $("status").textContent = "Camera ON — preview visible. Capture manually to send a photo.";
    socket.emit("participant:camera-status", "on");
  } catch (e) { $("status").textContent = "Camera permission nahi mili: " + e.message; }
};

$("capture").onclick = () => {
  if (!cameraStream || !cameraStream.getVideoTracks().some(t => t.readyState === "live")) return;
  const v = $("preview"); if (!v.videoWidth) return;
  const c = document.createElement("canvas"); const scale = Math.min(1, 1280 / v.videoWidth);
  c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  socket.emit("participant:photo", c.toDataURL("image/jpeg", 0.8));
  $("status").textContent = "Photo sent to admin.";
};

$("stopCamera").onclick = () => {
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
  cameraStream = null; $("preview").srcObject = null; $("capture").disabled = true; $("stopCamera").disabled = true; $("allow").disabled = false;
  socket.emit("participant:camera-status", "off"); $("status").textContent = "Camera stopped.";
};

$("shareScreen").onclick = async () => {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error("Is browser/device mein screen sharing supported nahi hai.");
    screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 5, max: 8 } }, audio: false });
    $("screenPreview").srcObject = screenStream; $("stopScreen").disabled = false; $("shareScreen").disabled = true;
    socket.emit("participant:screen-status", "on");
    $("status").textContent = "Screen sharing ON. Admin live view dekh sakta hai. Stop kabhi bhi dabayein.";
    const track = screenStream.getVideoTracks()[0];
    track.addEventListener("ended", stopScreen);
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    frameTimer = setInterval(() => {
      const v = $("screenPreview");
      if (!screenStream || !v.videoWidth) return;
      const scale = Math.min(1, 720 / v.videoWidth);
      canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      socket.emit("participant:screen-frame", canvas.toDataURL("image/jpeg", 0.48));
    }, 700);
  } catch (e) { $("status").textContent = "Screen share start nahi hua: " + e.message; }
};

function stopScreen() {
  if (frameTimer) clearInterval(frameTimer);
  frameTimer = null;
  if (screenStream) screenStream.getTracks().forEach(t => t.stop());
  screenStream = null; $("screenPreview").srcObject = null; $("stopScreen").disabled = true; $("shareScreen").disabled = false;
  socket.emit("participant:screen-status", "off");
  $("status").textContent = "Screen sharing stopped.";
}
$("stopScreen").onclick = stopScreen;
socket.on("participant:error", msg => $("status").textContent = msg);
window.addEventListener("pagehide", () => {
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
  if (screenStream) screenStream.getTracks().forEach(t => t.stop());
});
