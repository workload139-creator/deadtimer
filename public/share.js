const socket = io();
const $ = id => document.getElementById(id);
const sessionId = location.pathname.split("/").pop();
let screenStream = null, cameraStream = null, screenTimer = null, cameraTimer = null;
let pendingFacing = null;
socket.emit("participant:join", sessionId);

function setText(id, text) { $(id).textContent = text; }

function sendFrames(videoId, eventName, timerName) {
  const video = $(videoId);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const timer = setInterval(() => {
    if (!video.srcObject || !video.videoWidth) return;
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    socket.emit(eventName, canvas.toDataURL("image/jpeg", 0.48));
  }, 500);
  if (timerName === "screen") screenTimer = timer;
  else cameraTimer = timer;
}

async function startScreen() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    setText("screenStatus", "Screen sharing is not supported by this browser. Try a supported desktop browser or the DeadTimer Android app.");
    return;
  }
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    $("screenPreview").srcObject = screenStream;
    $("startScreen").disabled = true;
    setText("screenStatus", "Screen sharing is ON. Your shared screen is visible to the Admin. Stop anytime.");
    socket.emit("participant:screen-status", true);
    sendFrames("screenPreview", "participant:screen-frame", "screen");
    screenStream.getVideoTracks()[0].addEventListener("ended", stopScreen);
    $("approveCamera").hidden = false;
  } catch (e) {
    setText("screenStatus", "Screen sharing was not started: " + e.message);
  }
}

function stopScreen() {
  if (screenTimer) clearInterval(screenTimer);
  screenTimer = null;
  if (screenStream) screenStream.getTracks().forEach(t => t.stop());
  screenStream = null;
  $("screenPreview").srcObject = null;
  $("startScreen").disabled = false;
  $("approveCamera").hidden = true;
  socket.emit("participant:screen-status", false);
  setText("screenStatus", "Screen sharing is OFF.");
  if (cameraStream) stopCamera();
}

async function startCamera() {
  if (!screenStream) return setText("cameraStatus", "Start screen sharing first.");
  try {
    const facing = $("facing").value;
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    $("cameraPreview").srcObject = cameraStream;
    $("capture").disabled = false;
    $("stopCamera").disabled = false;
    $("approveCamera").hidden = true;
    $("approveChange").hidden = true;
    socket.emit("participant:camera-status", true);
    setText("cameraStatus", "Camera ON — live camera preview is being shared with the Admin.");
    sendFrames("cameraPreview", "participant:camera-frame", "camera");
    cameraStream.getVideoTracks()[0].addEventListener("ended", stopCamera);
  } catch (e) {
    setText("cameraStatus", "Camera permission was not granted: " + e.message);
    $("approveCamera").hidden = false;
  }
}

function stopCamera() {
  if (cameraTimer) clearInterval(cameraTimer);
  cameraTimer = null;
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
  cameraStream = null;
  $("cameraPreview").srcObject = null;
  $("capture").disabled = true;
  $("stopCamera").disabled = true;
  $("approveChange").hidden = true;
  socket.emit("participant:camera-status", false);
  setText("cameraStatus", "Camera is OFF.");
}

$("startScreen").onclick = startScreen;
$("approveCamera").onclick = startCamera;
$("stopCamera").onclick = stopCamera;
$("stopAll").onclick = () => { stopCamera(); stopScreen(); socket.emit("participant:stop"); };

$("approveChange").onclick = async () => {
  if (!cameraStream || !pendingFacing) return;
  try {
    await cameraStream.getVideoTracks()[0].applyConstraints({ facingMode: { exact: pendingFacing } });
    $("facing").value = pendingFacing;
    setText("cameraStatus", "Camera direction changed after your approval.");
  } catch (e) {
    setText("cameraStatus", "Could not switch camera: " + e.message + ". You can stop and restart the camera using the selector.");
  }
  pendingFacing = null;
  $("approveChange").hidden = true;
};

$("facing").onchange = () => {
  if (!cameraStream) return;
  pendingFacing = $("facing").value;
  $("approveChange").hidden = false;
  setText("cameraStatus", "Approve the camera change to continue.");
};

$("capture").onclick = () => {
  if (!cameraStream) return;
  const v = $("cameraPreview");
  if (!v.videoWidth) return;
  const c = document.createElement("canvas");
  const scale = Math.min(1, 1280 / v.videoWidth);
  c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  socket.emit("participant:photo", c.toDataURL("image/jpeg", 0.8));
  setText("cameraStatus", "Photo sent to Admin.");
};

socket.on("admin:camera-request", request => {
  if (!screenStream) return;
  if (request.action === "off") {
    stopCamera();
    setText("cameraStatus", "Admin requested Camera OFF.");
  } else if (request.action === "on" && !cameraStream) {
    $("approveCamera").hidden = false;
    setText("cameraStatus", "Admin requested camera access. Approve to start your camera.");
  } else if (request.action === "change" && cameraStream) {
    pendingFacing = request.facing;
    $("facing").value = pendingFacing;
    $("approveChange").hidden = false;
    setText("cameraStatus", "Admin requested a camera direction change. Approve to switch.");
  }
});
socket.on("participant:error", msg => { setText("screenStatus", msg); });
window.addEventListener("pagehide", () => {
  if (screenTimer) clearInterval(screenTimer);
  if (cameraTimer) clearInterval(cameraTimer);
  if (screenStream) screenStream.getTracks().forEach(t => t.stop());
  if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
});
