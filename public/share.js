const socket = io();
const $ = id => document.getElementById(id);
const sessionId = location.pathname.split("/").pop();
let cameraStream = null, frameTimer = null, pendingAdminRequest = false;
socket.emit("participant:join", sessionId);

async function startCamera() {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: $("facing").value }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 8, max: 10 } },
      audio: false
    });
    $("preview").srcObject = cameraStream;
    $("capture").disabled = false;
    $("stopCamera").disabled = false;
    $("allow").disabled = true;
    $("approveRequest").hidden = true;
    $("status").textContent = "Camera ON — live camera preview is being shared with the admin. Stop anytime.";
    socket.emit("participant:camera-status", "on");
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    frameTimer = setInterval(() => {
      if (!cameraStream || !$("preview").videoWidth) return;
      const v = $("preview"), scale = Math.min(1, 640 / v.videoWidth);
      canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      socket.emit("participant:camera-frame", canvas.toDataURL("image/jpeg", 0.5));
    }, 500);
    cameraStream.getVideoTracks()[0].addEventListener("ended", stopCamera);
  } catch (e) {
    $("status").textContent = "Camera permission nahi mili: " + e.message;
    $("allow").disabled = false;
    pendingAdminRequest = false;
    $("approveRequest").hidden = true;
  }
}

function stopCamera() {
  if (frameTimer) clearInterval(frameTimer);
  frameTimer = null;
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
  cameraStream = null;
  $("preview").srcObject = null;
  $("capture").disabled = true;
  $("stopCamera").disabled = true;
  $("allow").disabled = false;
  $("approveRequest").hidden = true;
  socket.emit("participant:camera-status", "off");
  $("status").textContent = "Camera OFF.";
}

$("allow").onclick = startCamera;
$("approveRequest").onclick = startCamera;
$("stopCamera").onclick = stopCamera;

$("capture").onclick = () => {
  if (!cameraStream || !cameraStream.getVideoTracks().some(t => t.readyState === "live")) return;
  const v = $("preview"); if (!v.videoWidth) return;
  const c = document.createElement("canvas"), scale = Math.min(1, 1280 / v.videoWidth);
  c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  socket.emit("participant:photo", c.toDataURL("image/jpeg", 0.8));
  $("status").textContent = "Photo sent to admin.";
};

socket.on("admin:camera-request", action => {
  if (action === "off") {
    stopCamera();
    $("status").textContent = "Admin ne camera OFF kar diya.";
    return;
  }
  if (action === "on" && !cameraStream) {
    pendingAdminRequest = true;
    $("approveRequest").hidden = false;
    $("status").textContent = "Admin camera ON request bhej raha hai. Start karne ke liye Approve dabayein.";
  }
});
socket.on("participant:error", msg => $("status").textContent = msg);
window.addEventListener("pagehide", () => {
  if (frameTimer) clearInterval(frameTimer);
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
});
