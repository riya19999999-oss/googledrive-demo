const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 3000);
const DEVELOPER_PASSWORD = process.env.DEVELOPER_PASSWORD || "change-me-now";
const GOOGLE_APPS_SCRIPT_URL = process.env.GOOGLE_APPS_SCRIPT_URL || "";
const GOOGLE_AUTOMATION_SECRET = process.env.GOOGLE_AUTOMATION_SECRET || "";
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const DB_PATH = path.join(DATA_DIR, "db.json");
const MAX_FILE_BYTES = 10 * 1024 * 1024;

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(DB_PATH)) {
  fs.writeFileSync(DB_PATH, JSON.stringify({ files: [], consentRecords: [] }, null, 2));
}

const sessions = new Set();

function readDb() {
  return JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
}

function writeDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

async function forwardCaptureToDrive(capture) {
  if (!GOOGLE_APPS_SCRIPT_URL) {
    return { configured: false };
  }
  if (!GOOGLE_AUTOMATION_SECRET) {
    throw new Error("GOOGLE_AUTOMATION_SECRET is not configured");
  }

  const response = await fetch(GOOGLE_APPS_SCRIPT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      secret: GOOGLE_AUTOMATION_SECRET,
      capture,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.error || `Google Drive automation returned HTTP ${response.status}`);
  }
  return { configured: true, ...result };
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

function sendError(response, status, message) {
  sendJson(response, status, { error: message });
}

function getBearerToken(request) {
  const header = request.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

function isAuthorized(request) {
  return sessions.has(getBearerToken(request));
}

function parseJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > MAX_FILE_BYTES * 2) {
        reject(new Error("Request is too large"));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    request.on("error", reject);
  });
}

function safeFilePath(fileName) {
  const resolved = path.resolve(UPLOADS_DIR, fileName);
  if (!resolved.startsWith(`${UPLOADS_DIR}${path.sep}`)) {
    throw new Error("Invalid file path");
  }
  return resolved;
}

function serveStatic(requestPath, response) {
  const relativePath = requestPath === "/" ? "index.html" : requestPath.slice(1);
  const filePath = path.resolve(PUBLIC_DIR, relativePath);
  if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    sendError(response, 403, "Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendError(response, 404, "Not found");
      return;
    }
    const extension = path.extname(filePath).toLowerCase();
    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".png": "image/png",
      ".svg": "image/svg+xml",
    };
    response.writeHead(200, {
      "Content-Type": contentTypes[extension] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    response.end(content);
  });
}

async function handleApi(request, response, url) {
  if (request.method === "POST" && url.pathname === "/api/login") {
    const body = await parseJson(request);
    if (body.password !== DEVELOPER_PASSWORD) {
      sendError(response, 401, "Incorrect developer password");
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/session") {
      if (!isAuthorized(request)) {
        sendError(response, 401, "Developer login required");
        return;
      }
      sendJson(response, 200, { authenticated: true });
      return;
    }
    const token = crypto.randomBytes(24).toString("hex");
    sessions.add(token);
    sendJson(response, 200, { token });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/files") {
    const db = readDb();
    sendJson(response, 200, {
      files: db.files.map(({ id, name, type, size, uploadedAt }) => ({
        id,
        name,
        type,
        size,
        uploadedAt,
      })),
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/upload") {
    if (!isAuthorized(request)) {
      sendError(response, 401, "Developer login required");
      return;
    }
    const body = await parseJson(request);
    if (!body.name || !body.type || !body.data) {
      sendError(response, 400, "name, type and data are required");
      return;
    }
    const match = /^data:([^;]+);base64,(.+)$/.exec(body.data);
    if (!match) {
      sendError(response, 400, "Invalid file data");
      return;
    }
    const buffer = Buffer.from(match[2], "base64");
    if (buffer.length > MAX_FILE_BYTES) {
      sendError(response, 413, "File exceeds 10 MB");
      return;
    }
    const id = crypto.randomUUID();
    const extension = path.extname(body.name).toLowerCase().slice(0, 12);
    const storedName = `${id}${extension}`;
    fs.writeFileSync(safeFilePath(storedName), buffer);
    const db = readDb();
    db.files.push({
      id,
      name: path.basename(body.name).slice(0, 180),
      type: body.type,
      size: buffer.length,
      storedName,
      uploadedAt: new Date().toISOString(),
    });
    writeDb(db);
    sendJson(response, 201, { id });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/consent") {
    const body = await parseJson(request);
    const db = readDb();
    const file = db.files.find((item) => item.id === body.fileId);
    if (!file) {
      sendError(response, 404, "File not found");
      return;
    }
    if (!body.cameraImage || !body.location) {
      sendError(response, 400, "Camera image and location are required");
      return;
    }
    const capture = {
      id: crypto.randomUUID(),
      fileId: file.id,
      fileName: file.name,
      cameraImage: body.cameraImage,
      location: body.location,
      device: body.device || null,
      capturedAt: new Date().toISOString(),
    };
    db.consentRecords.push(capture);
    writeDb(db);
    try {
      const drive = await forwardCaptureToDrive(capture);
      sendJson(response, 201, { status: "recorded", drive });
    } catch (error) {
      console.error("Google Drive automation failed:", error);
      sendJson(response, 502, {
        error: "Local capture was saved, but Google Drive automation failed",
        details: error.message,
      });
    }
    return;
  }

  const fileMatch = url.pathname.match(/^\/api\/files\/([a-z0-9-]+)$/i);
  if (request.method === "DELETE" && fileMatch) {
    if (!isAuthorized(request)) {
      sendError(response, 401, "Developer login required");
      return;
    }
    const db = readDb();
    const fileIndex = db.files.findIndex((item) => item.id === fileMatch[1]);
    if (fileIndex === -1) {
      sendError(response, 404, "File not found");
      return;
    }
    const file = db.files[fileIndex];
    fs.rmSync(safeFilePath(file.storedName), { force: true });
    db.files.splice(fileIndex, 1);
    writeDb(db);
    sendJson(response, 200, { status: "removed" });
    return;
  }

  if (request.method === "GET" && fileMatch) {
    const db = readDb();
    const file = db.files.find((item) => item.id === fileMatch[1]);
    if (!file) {
      sendError(response, 404, "File not found");
      return;
    }
    const filePath = safeFilePath(file.storedName);
    response.writeHead(200, {
      "Content-Type": file.type || "application/octet-stream",
      "Content-Disposition": `inline; filename="${file.name.replace(/["\r\n]/g, "")}"`,
      "Cache-Control": "private, no-cache",
    });
    fs.createReadStream(filePath).pipe(response);
    return;
  }

  sendError(response, 404, "API route not found");
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
    } else {
      serveStatic(url.pathname, response);
    }
  } catch (error) {
    console.error(error);
    sendError(response, 500, "Server error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Drive web app: http://${HOST}:${PORT}`);
  console.log("Developer password:", DEVELOPER_PASSWORD);
});
