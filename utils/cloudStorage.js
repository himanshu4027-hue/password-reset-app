/**
 * Cloud Storage Utilities
 * Supports: Google Drive, Dropbox, Backblaze B2
 * All free tier options for backup storage
 */

// ── Google Drive Upload ───────────────────────────────────────────────────────
async function uploadToGoogleDrive(fileBuffer, fileName, mimeType = 'application/json') {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_REFRESH_TOKEN) {
    return { ok: false, reason: 'Google Drive not configured' };
  }

  try {
    const { google } = require('googleapis');

    const oauth2Client = new google.auth.OAuth2(
      process.env.GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET,
      'urn:ietf:wg:oauth:2.0:oob'
    );

    oauth2Client.setCredentials({
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN,
    });

    const drive = google.drive({ version: 'v3', auth: oauth2Client });

    const { Readable } = require('stream');
    const stream = Readable.from(fileBuffer);

    const fileMetadata = {
      name: fileName,
      parents: process.env.GOOGLE_DRIVE_FOLDER_ID
        ? [process.env.GOOGLE_DRIVE_FOLDER_ID]
        : undefined,
    };

    const response = await drive.files.create({
      requestBody: fileMetadata,
      media: { mimeType, body: stream },
      fields: 'id, webViewLink',
    });

    console.log('[CloudStorage] Google Drive upload success:', response.data.id);
    return {
      ok: true,
      fileId: response.data.id,
      url: response.data.webViewLink,
      service: 'googleDrive',
    };
  } catch (error) {
    console.error('[CloudStorage] Google Drive error:', error.message);
    return { ok: false, reason: error.message, service: 'googleDrive' };
  }
}

// ── Dropbox Upload ────────────────────────────────────────────────────────────
async function uploadToDropbox(fileBuffer, fileName) {
  if (!process.env.DROPBOX_ACCESS_TOKEN) {
    return { ok: false, reason: 'Dropbox not configured' };
  }

  try {
    const axios = require('axios');

    const response = await axios.post(
      'https://content.dropboxapi.com/2/files/upload',
      fileBuffer,
      {
        headers: {
          Authorization: `Bearer ${process.env.DROPBOX_ACCESS_TOKEN}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': JSON.stringify({
            path: `/MahamayaTraders/Backups/${fileName}`,
            mode: 'add',
            autorename: true,
            mute: false,
          }),
        },
        timeout: 30000,
      }
    );

    console.log('[CloudStorage] Dropbox upload success:', response.data.id);
    return {
      ok: true,
      fileId: response.data.id,
      url: `https://www.dropbox.com/home/MahamayaTraders/Backups`,
      service: 'dropbox',
    };
  } catch (error) {
    console.error('[CloudStorage] Dropbox error:', error.message);
    return { ok: false, reason: error.message, service: 'dropbox' };
  }
}

// ── Backblaze B2 Upload ───────────────────────────────────────────────────────
async function uploadToBackblaze(fileBuffer, fileName) {
  if (!process.env.B2_APPLICATION_KEY_ID || !process.env.B2_APPLICATION_KEY) {
    return { ok: false, reason: 'Backblaze B2 not configured' };
  }

  try {
    const axios = require('axios');
    const crypto = require('crypto');

    // Step 1: Authorize account
    const authResponse = await axios.get(
      'https://api.backblazeb2.com/b2api/v2/b2_authorize_account',
      {
        auth: {
          username: process.env.B2_APPLICATION_KEY_ID,
          password: process.env.B2_APPLICATION_KEY,
        },
      }
    );

    const { apiUrl, authorizationToken, downloadUrl } = authResponse.data;

    // Step 2: Get upload URL
    const uploadUrlResponse = await axios.post(
      `${apiUrl}/b2api/v2/b2_get_upload_url`,
      { bucketId: process.env.B2_BUCKET_ID },
      { headers: { Authorization: authorizationToken } }
    );

    const { uploadUrl, uploadAuthorizationToken } = uploadUrlResponse.data;

    // Step 3: Upload file
    const sha1 = crypto.createHash('sha1').update(fileBuffer).digest('hex');

    const uploadResponse = await axios.post(uploadUrl, fileBuffer, {
      headers: {
        Authorization: uploadAuthorizationToken,
        'X-Bz-File-Name': encodeURIComponent(`MahamayaTraders/Backups/${fileName}`),
        'Content-Type': 'application/json',
        'Content-Length': fileBuffer.length,
        'X-Bz-Content-Sha1': sha1,
      },
    });

    const fileId = uploadResponse.data.fileId;
    const fileUrl = `${downloadUrl}/file/${process.env.B2_BUCKET_NAME}/MahamayaTraders/Backups/${fileName}`;

    console.log('[CloudStorage] Backblaze B2 upload success:', fileId);
    return { ok: true, fileId, url: fileUrl, service: 'backblaze' };
  } catch (error) {
    console.error('[CloudStorage] Backblaze error:', error.message);
    return { ok: false, reason: error.message, service: 'backblaze' };
  }
}

// ── Upload to All Configured Services ─────────────────────────────────────────
async function uploadToAllClouds(jsonStr, fileName) {
  const fileBuffer = Buffer.from(jsonStr, 'utf8');
  const results = {};

  // Run all uploads in parallel
  const [driveResult, dropboxResult, b2Result] = await Promise.allSettled([
    uploadToGoogleDrive(fileBuffer, fileName),
    uploadToDropbox(fileBuffer, fileName),
    uploadToBackblaze(fileBuffer, fileName),
  ]);

  if (driveResult.status === 'fulfilled' && driveResult.value.ok) {
    results.googleDrive = {
      fileId: driveResult.value.fileId,
      url: driveResult.value.url,
      uploadedAt: new Date(),
    };
  }

  if (dropboxResult.status === 'fulfilled' && dropboxResult.value.ok) {
    results.dropbox = {
      fileId: dropboxResult.value.fileId,
      url: dropboxResult.value.url,
      uploadedAt: new Date(),
    };
  }

  if (b2Result.status === 'fulfilled' && b2Result.value.ok) {
    results.backblaze = {
      fileId: b2Result.value.fileId,
      url: b2Result.value.url,
      uploadedAt: new Date(),
    };
  }

  const successCount = Object.keys(results).length;
  console.log(`[CloudStorage] Uploaded to ${successCount}/3 cloud services`);

  return {
    cloudUploads: results,
    successCount,
    services: Object.keys(results),
  };
}

module.exports = {
  uploadToGoogleDrive,
  uploadToDropbox,
  uploadToBackblaze,
  uploadToAllClouds,
};
