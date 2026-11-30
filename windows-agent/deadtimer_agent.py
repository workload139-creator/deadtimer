"""DeadTimer Windows Remote Agent (visible, user-started, consent-based).

Install: py -m pip install -r requirements.txt
Run:     py deadtimer_agent.py

The agent never installs itself as a service or starts at boot. It asks for explicit
local confirmation every run, shows a visible console status, and supports only
screen frames plus basic mouse/keyboard input. Stop with Ctrl+C or the Stop button
in the DeadTimer admin page.
"""
import base64, getpass, io, sys, time
import socketio
import mss
from PIL import Image
import pyautogui

SERVER = "https://deadtimer.onrender.com"
pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.02

token = input("Paste your DeadTimer one-time Windows pairing token: ").strip()
if len(token) < 24:
    print("Invalid pairing token."); sys.exit(1)
print("\nThis will share your screen and allow an authorized admin to move/click/type.")
print("No files, passwords, shell commands, microphone or camera are shared.")
if input('Type "I APPROVE" on this PC to continue: ').strip() != "I APPROVE":
    print("Cancelled locally."); sys.exit(0)

sio = socketio.Client(reconnection=True, logger=False, engineio_logger=False)
running = True

@sio.event
def connect():
    print("Connected to DeadTimer. Requesting approved pairing...")
    sio.emit("remote:device:join", {"token": token})

@sio.on("remote:status")
def status(data):
    print("Status:", data.get("status", "unknown"))

@sio.on("remote:error")
def error(message):
    print("Server:", message)

@sio.on("remote:admin-connected")
def admin_connected(_data):
    print("Admin connected. Screen sharing and remote input are now active.")

@sio.on("remote:input")
def remote_input(data):
    try:
        kind = data.get("type")
        width, height = pyautogui.size()
        if kind == "move":
            pyautogui.moveTo(int(max(0,min(1,data["x"])) * (width-1)),
                             int(max(0,min(1,data["y"])) * (height-1)))
        elif kind == "click":
            pyautogui.click(button=data.get("button","left"))
        elif kind == "scroll":
            pyautogui.scroll(int(data.get("delta",0)))
        elif kind == "key":
            key = data.get("key","").lower()
            allowed = set("abcdefghijklmnopqrstuvwxyz0123456789") | {
                "enter","tab","space","backspace","delete","esc","up","down","left","right",
                "home","end","pageup","pagedown"
            }
            if key in allowed:
                pyautogui.press(key)
    except Exception as exc:
        print("Input ignored:", exc)

@sio.on("remote:status")
def remote_status(data):
    if data.get("status") in ("stopped","revoked"):
        print("Remote session ended by the device/admin.")
        sio.disconnect()

def capture_loop():
    global running
    with mss.mss() as grabber:
        while running and sio.connected:
            try:
                shot = grabber.grab(grabber.monitors[1])
                image = Image.frombytes("RGB", shot.size, shot.rgb)
                image.thumbnail((1280, 800))
                buf = io.BytesIO()
                image.save(buf, format="JPEG", quality=55, optimize=True)
                frame = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
                sio.emit("remote:frame", frame)
                time.sleep(0.22)
            except KeyboardInterrupt:
                break
            except Exception as exc:
                print("Screen capture stopped:", exc)
                time.sleep(1)

try:
    sio.connect(SERVER, transports=["websocket","polling"], wait_timeout=20)
    print("Visible agent running. Press Ctrl+C to stop.")
    capture_loop()
except KeyboardInterrupt:
    pass
except Exception as exc:
    print("Connection failed:", exc)
finally:
    running = False
    if sio.connected:
        sio.emit("remote:device:stop")
        sio.disconnect()
    print("DeadTimer agent stopped.")
