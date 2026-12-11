# Drive Consent Web App

A small Google Drive-style web app with:

- developer-only uploads through a password login
- public file viewing
- transparent camera and location permission prompts
- a JSON database for file metadata and consent records

## Run

Set a strong developer password and start the server:

```powershell
$env:DEVELOPER_PASSWORD = "your-strong-password"
node server.js
```

Open `http://127.0.0.1:3000`.

Camera and location access require localhost or HTTPS. The app asks for both permissions visibly and records a single photo plus coordinates only after the visitor allows them.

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
