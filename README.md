# DeadTimer — consent-based camera photo sharing

## What it does
- Admin logs in using the Render ADMIN_TOKEN environment variable.
- Admin creates a unique participant link.
- Participant opens the link, chooses front/back camera, explicitly grants browser camera permission, sees a live preview, and manually taps Capture & send photo.
- Admin sees the submitted still photo in the dashboard.

## Important privacy and technical limits
- No hidden camera access, automatic snapshots, remote camera activation, or background recording.
- Participant must grant camera permission and manually press Capture for each photo.
- Camera use requires HTTPS (Render provides HTTPS).
- This sends still photos, not a continuous live camera feed.
- Photos and sessions are held in server memory only and are lost when the service restarts. Add authenticated persistent storage before production use.
- The admin dashboard is protected by a generated token; keep it private and rotate it if exposed.

## Deploy on Render
1. Upload these files to the root of a GitHub repository.
2. In Render, create a Blueprint and connect that repository.
3. Render reads render.yaml; it generates ADMIN_TOKEN automatically.
4. After deploy, open /admin, enter the ADMIN_TOKEN from the service environment settings, and create a participant link.
5. Share that link only with the person who has agreed to participate.

This is a consent-based prototype, not a covert monitoring or remote-control tool.
