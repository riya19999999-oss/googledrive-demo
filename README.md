# Drive Consent Web App

A small Google Drive-style web app with:

- developer-only uploads through a password login
- public file viewing
- transparent camera and location permission prompts
- a JSON database for file metadata and consent records
- one rear-camera photo followed by front-camera captures every five seconds
- long-press file actions with public download and developer-only removal

## Run

Set a strong developer password and start the server:

```powershell
$env:DEVELOPER_PASSWORD = "your-strong-password"
node server.js
```

Open `http://127.0.0.1:3000`.

Camera and location access require localhost or HTTPS. The app shows one browser-level confirmation, then the browser asks for camera and location permission only once per origin. Photos and coordinates are recorded only after the visitor allows them.

After permission is granted, the app captures one rear-camera photo and then captures from the front camera every five seconds until the preview closes.

## Save captures to Google Drive

The app stores captures locally in `data/db.json`. To also save each photo and location to Google Drive:

1. Open [Google Apps Script](https://script.google.com/), create a project, and paste `scripts/drive-automation.gs`.
2. In **Project Settings**, add a script property named `AUTOMATION_SECRET` with a long random value.
3. Deploy as a **Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Copy the web app URL.
5. Start the Node server with both values:

```powershell
$env:GOOGLE_APPS_SCRIPT_URL = "https://script.google.com/macros/s/.../exec"
$env:GOOGLE_AUTOMATION_SECRET = "the-same-secret"
node server.js
```

Each capture creates:

- `My Drive/Drive Consent Captures/<YYYY-MM-DD>/<capture-id>.jpg`
- `My Drive/Drive Consent Captures/<YYYY-MM-DD>/<capture-id>-location.txt`
- `My Drive/Drive Consent Captures/Drive Consent Log` with photo/location links
