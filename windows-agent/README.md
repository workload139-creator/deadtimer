# DeadTimer Windows Remote Agent

## Run manually (no background service)
1. Install Python 3.10+ on the Windows PC.
2. Open PowerShell in this folder.
3. Run `py -m pip install -r requirements.txt`.
4. Run `py deadtimer_agent.py`.
5. Paste the 10-minute pairing token from DeadTimer and type `I APPROVE` on the PC.

The console remains visible while active. Press Ctrl+C or revoke from the admin page to stop.

## Safety
- No automatic startup, hidden process, persistence, shell execution, file transfer, camera, or microphone.
- Remote input is limited to mouse move/click/scroll and a small allowlist of individual keys.
- Pairing expires after 10 minutes and is revoked by either side.
- Use only on a PC you own or are authorized to administer.
