const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    tls: { rejectUnauthorized: false },
  });

  return transporter;
}

// ── Send Password Reset Email ──────────────────────────────────────────────
async function sendPasswordResetEmail({ toEmail, resetToken, userEmail, newTempPassword }) {
  const recoveryEmail = process.env.ADMIN_RECOVERY_EMAIL || 'shubhanshu97@gmail.com';
  const shopName = process.env.SHOP_NAME || 'MAHAMAYA TRADERS';
  const shopPhone = process.env.SHOP_PHONE1 || '9407306027';
  const shopAddress = process.env.SHOP_ADDRESS || 'Main Road Amgaon Bada';

  const isTokenBased = !!resetToken;

  const emailBody = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <style>
    body { font-family: 'Courier New', monospace; background: #fdf8f3; margin: 0; padding: 20px; }
    .container { max-width: 500px; margin: 0 auto; background: white; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 24px rgba(232,93,4,0.15); }
    .header { background: linear-gradient(135deg, #e85d04, #f48c06); padding: 24px; text-align: center; }
    .header h1 { color: white; font-size: 24px; margin: 0 0 4px; letter-spacing: 2px; }
    .header p { color: rgba(255,255,255,0.85); font-size: 12px; margin: 0; }
    .body { padding: 28px 24px; }
    .alert { background: #fff3e0; border: 2px solid #fbbf24; border-radius: 10px; padding: 16px; margin-bottom: 20px; }
    .password-box { background: linear-gradient(135deg, #f0fdf4, #dcfce7); border: 2px solid #86efac; border-radius: 12px; padding: 20px; text-align: center; margin: 20px 0; }
    .password { font-size: 28px; font-weight: 900; color: #15803d; font-family: 'Courier New', monospace; letter-spacing: 4px; }
    .steps { background: #f0f9ff; border: 1.5px solid #bae6fd; border-radius: 10px; padding: 16px; margin: 16px 0; }
    .step { display: flex; gap: 10px; margin-bottom: 10px; align-items: flex-start; }
    .step-num { background: #0369a1; color: white; border-radius: 50%; width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 11px; flex-shrink: 0; margin-top: 1px; }
    .footer { background: #1c1003; padding: 16px 24px; text-align: center; }
    .footer p { color: #ffd700; margin: 0 0 4px; font-size: 12px; }
    .footer small { color: rgba(255,255,255,0.5); font-size: 10px; }
    .warning { color: #9a3412; font-size: 11px; font-weight: 700; margin-top: 12px; }
  </style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>🔐 PASSWORD RESET</h1>
    <p>${shopName} · ${shopAddress}</p>
  </div>
  <div class="body">
    <p style="color:#7c6e60; font-size:13px; margin:0 0 16px;">
      A password reset was requested for account: <strong style="color:#1c1003">${userEmail}</strong>
    </p>
    
    ${isTokenBased ? `
    <div class="alert">
      <p style="margin:0; font-size:12px; color:#92400e;">
        ⏰ <strong>This reset link expires in 15 minutes.</strong><br/>
        If you did not request this, please ignore this email and your password remains unchanged.
      </p>
    </div>
    ` : ''}

    <div class="password-box">
      <p style="margin:0 0 8px; font-size:12px; color:#166534; font-weight:700;">
        ${isTokenBased ? 'Your Temporary Password:' : 'New Temporary Password / नया अस्थायी पासवर्ड:'}
      </p>
      <div class="password">${newTempPassword}</div>
      <p style="margin:8px 0 0; font-size:10px; color:#4ade80;">
        Copy this password exactly as shown / ठीक इसी तरह कॉपी करें
      </p>
    </div>

    <div class="steps">
      <p style="margin:0 0 10px; font-size:12px; font-weight:800; color:#0369a1;">📋 Steps to regain access:</p>
      <div class="step">
        <div class="step-num">1</div>
        <p style="margin:0; font-size:12px; color:#1c1003;">Open Mahamaya Traders app on your device</p>
      </div>
      <div class="step">
        <div class="step-num">2</div>
        <p style="margin:0; font-size:12px; color:#1c1003;">Login with: <strong>${userEmail}</strong></p>
      </div>
      <div class="step">
        <div class="step-num">3</div>
        <p style="margin:0; font-size:12px; color:#1c1003;">Use the password above to login</p>
      </div>
      <div class="step">
        <div class="step-num">4</div>
        <p style="margin:0; font-size:12px; color:#1c1003;">Go to <strong>Settings → Security → Change Password</strong></p>
      </div>
    </div>

    <p class="warning">
      ⚠️ नोट: यह पासवर्ड एकदम अस्थायी है। लॉगिन के बाद तुरंत बदलें।<br/>
      (This is a temporary password. Change it immediately after login.)
    </p>
  </div>
  <div class="footer">
    <p>🙏 ${shopName}</p>
    <small>${shopAddress} · 📞 ${shopPhone}</small>
  </div>
</div>
</body>
</html>`;

  const mailOptions = {
    from: `"${shopName} App" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`,
    to: recoveryEmail, // Always send to the fixed recovery email
    subject: `🔐 Password Reset - ${shopName} App`,
    html: emailBody,
    text: `Password Reset - ${shopName}\n\nTemporary Password: ${newTempPassword}\n\nLogin with ${userEmail} and change password in Settings.`,
  };

  const t = getTransporter();
  await t.sendMail(mailOptions);
  console.log(`[Email] Password reset sent to ${recoveryEmail} for user ${userEmail}`);
}

// ── Send Backup Notification Email ────────────────────────────────────────
async function sendBackupNotificationEmail({ toEmail, backupStats, cloudUploads }) {
  const shopName = process.env.SHOP_NAME || 'MAHAMAYA TRADERS';
  const emailBody = `
<html><body style="font-family:'Courier New',monospace;background:#fdf8f3;padding:20px;">
<div style="max-width:480px;margin:0 auto;background:white;border-radius:12px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#e85d04,#f48c06);padding:20px;text-align:center;">
    <h2 style="color:white;margin:0;">✅ Backup Completed</h2>
    <p style="color:rgba(255,255,255,.8);margin:4px 0 0;font-size:12px;">${shopName}</p>
  </div>
  <div style="padding:20px;">
    <p style="color:#1b4332;font-weight:700;margin:0 0 12px;">Daily backup completed successfully!</p>
    <div style="background:#f0fdf4;border:1.5px solid #86efac;border-radius:10px;padding:14px;margin-bottom:14px;">
      <p style="margin:0 0 6px;font-size:12px;color:#1b4332;"><strong>📊 Backup Stats:</strong></p>
      <p style="margin:0;font-size:11px;color:#4ade80;">
        Products: ${backupStats.products} | Customers: ${backupStats.customers}<br/>
        Invoices: ${backupStats.invoices} | Vendors: ${backupStats.vendors}
      </p>
    </div>
    ${cloudUploads ? `
    <div style="background:#e0f2fe;border:1.5px solid #93c5fd;border-radius:10px;padding:14px;">
      <p style="margin:0;font-size:12px;color:#0369a1;font-weight:700;">☁️ Cloud Uploads:</p>
      ${cloudUploads.googleDrive ? '<p style="margin:4px 0 0;font-size:11px;color:#0369a1;">✅ Google Drive</p>' : ''}
      ${cloudUploads.dropbox ? '<p style="margin:4px 0 0;font-size:11px;color:#0369a1;">✅ Dropbox</p>' : ''}
      ${cloudUploads.backblaze ? '<p style="margin:4px 0 0;font-size:11px;color:#0369a1;">✅ Backblaze B2</p>' : ''}
    </div>
    ` : ''}
    <p style="margin:14px 0 0;font-size:11px;color:#7c6e60;">
      🕐 ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
    </p>
  </div>
</div>
</body></html>`;

  const t = getTransporter();
  await t.sendMail({
    from: `"${shopName} App" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`,
    to: toEmail || process.env.ADMIN_RECOVERY_EMAIL,
    subject: `✅ Daily Backup Complete - ${shopName}`,
    html: emailBody,
  });
}

module.exports = { sendPasswordResetEmail, sendBackupNotificationEmail };
