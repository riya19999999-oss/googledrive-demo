const ROOT_FOLDER_NAME = "Drive Consent Captures";
const LOG_SHEET_NAME = "Drive Consent Log";

function doPost(request) {
  try {
    const payload = JSON.parse(request.postData.contents);
    const expectedSecret = PropertiesService.getScriptProperties().getProperty("REVENGE_DRIVE_SITE");

    if (!expectedSecret || payload.secret !== expectedSecret) {
      return jsonResponse({ ok: false, error: "Unauthorized" }, 401);
    }

    const capture = payload.capture;
    if (!capture || !capture.cameraImage || !capture.location) {
      return jsonResponse({ ok: false, error: "Camera image and location are required" }, 400);
    }

    const rootFolder = getOrCreateFolder(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
    const dateFolder = getOrCreateFolder(rootFolder, capture.capturedAt.slice(0, 10));
    const baseName = sanitizeFileName(capture.id || capture.fileId);

    const photoBlob = Utilities.newBlob(
      Utilities.base64Decode(capture.cameraImage.split(",")[1]),
      "image/jpeg",
      `${baseName}.jpg`
    );
    const photoFile = dateFolder.createFile(photoBlob);

    const locationText = [
      `File: ${capture.fileName}`,
      `Captured at: ${capture.capturedAt}`,
      `Latitude: ${capture.location.latitude}`,
      `Longitude: ${capture.location.longitude}`,
      `Accuracy (meters): ${capture.location.accuracy || "unknown"}`,
      `Google Maps: https://www.google.com/maps?q=${capture.location.latitude},${capture.location.longitude}`,
    ].join("\n");
    const locationFile = dateFolder.createFile(
      `${baseName}-location.txt`,
      locationText,
      MimeType.PLAIN_TEXT
    );

    const sheet = getOrCreateLogSheet(rootFolder);
    sheet.appendRow([
      capture.capturedAt,
      capture.fileId,
      capture.fileName,
      capture.location.latitude,
      capture.location.longitude,
      capture.location.accuracy || "",
      photoFile.getUrl(),
      locationFile.getUrl(),
    ]);

    return jsonResponse({
      ok: true,
      photoUrl: photoFile.getUrl(),
      locationUrl: locationFile.getUrl(),
      sheetUrl: sheet.getParent().getUrl(),
    });
  } catch (error) {
    return jsonResponse({ ok: false, error: error.message }, 500);
  }
}

function getOrCreateFolder(parent, name) {
  const matches = parent.getFoldersByName(name);
  return matches.hasNext() ? matches.next() : parent.createFolder(name);
}

function getOrCreateLogSheet(rootFolder) {
  const matches = rootFolder.getFilesByName(LOG_SHEET_NAME);
  if (matches.hasNext()) {
    return SpreadsheetApp.openById(matches.next().getId()).getActiveSheet();
  }

  const spreadsheet = SpreadsheetApp.create(LOG_SHEET_NAME);
  const file = DriveApp.getFileById(spreadsheet.getId());
  rootFolder.addFile(file);
  DriveApp.getRootFolder().removeFile(file);

  const sheet = spreadsheet.getActiveSheet();
  sheet.appendRow([
    "Captured At",
    "File ID",
    "File Name",
    "Latitude",
    "Longitude",
    "Accuracy (meters)",
    "Photo URL",
    "Location URL",
  ]);
  sheet.setFrozenRows(1);
  return sheet;
}

function sanitizeFileName(value) {
  return String(value || "capture").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

function jsonResponse(payload, statusCode) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
