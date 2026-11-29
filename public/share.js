const socket = io();
const $ = id => document.getElementById(id);
const sessionId = location.pathname.split("/").pop();
let stream = null;
socket.emit("participant:join", sessionId);

$("allow").onclick = async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: $("facing").value }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    $("preview").srcObject = stream;
    $("capture").disabled = false;
    $("stop").disabled = false;
    $("allow").disabled = true;
    $("status").textContent = "Camera is ON. Preview visible. Tap Capture to send one photo.";
    socket.emit("participant:camera-status", "on");
  } catch (e) {
    $("status").textContent = "Camera permission nahi mili ya camera available nahi hai: " + e.message;
  }
};

$("capture").onclick = () => {
  if (!stream || !stream.getVideoTracks().some(t => t.readyState === "live")) return;
  const video = $("preview");
  if (!video.videoWidth) return $("status").textContent = "Camera ready hone ka wait karein.";
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  socket.emit("participant:photo", canvas.toDataURL("image/jpeg", 0.82));
  $("status").textContent = "Photo sent to Admin Panel.";
};

function stopCamera() {
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null;
  $("preview").srcObject = null;
  $("capture").disabled = true;
  $("stop").disabled = true;
  $("allow").disabled = false;
  $("status").textContent = "Camera stopped.";
  socket.emit("participant:camera-status", "off");
  socket.emit("participant:stop");
}
$("stop").onclick = stopCamera;
window.addEventListener("pagehide", () => { if (stream) stream.getTracks().forEach(t => t.stop()); });
