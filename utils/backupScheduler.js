const cron = require('node-cron');
const AppData = require('../models/AppData');
const Backup = require('../models/Backup');
const User = require('../models/User');
const { uploadToAllClouds } = require('./cloudStorage');
const { sendBackupNotificationEmail } = require('./emailService');

let scheduledTask = null;

// ── Create backup for a shop ───────────────────────────────────────────────────
async function createBackup(shopId, type = 'auto') {
  try {
    console.log(`[Backup] Starting ${type} backup for shop: ${shopId}`);

    const appData = await AppData.findOne({ shopId });
    if (!appData) {
      console.log(`[Backup] No data found for shop: ${shopId}`);
      return null;
    }

    const now = new Date();
    const dateStr = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `mahamaya_backup_${shopId}_${dateStr}.json`;

    const snapshot = {
      products: appData.products,
      customers: appData.customers,
      invoices: appData.invoices,
      deletedInvoices: appData.deletedInvoices,
      vendors: appData.vendors,
      promotions: appData.promotions,
      settings: appData.settings,
      backupMeta: {
        shopId,
        createdAt: now.toISOString(),
        type,
        version: appData.dataVersion || 1,
      },
    };

    const jsonStr = JSON.stringify(snapshot, null, 2);
    const jsonBuffer = Buffer.from(jsonStr, 'utf8');

    // Upload to all configured cloud services
    let cloudResult = { cloudUploads: {}, successCount: 0, services: [] };
    try {
      cloudResult = await uploadToAllClouds(jsonStr, fileName);
    } catch (e) {
      console.warn('[Backup] Cloud upload failed (backup still saved locally):', e.message);
    }

    // Save backup record to MongoDB
    const backup = await Backup.create({
      shopId,
      userId: appData.userId,
      fileName,
      type,
      dataSnapshot: snapshot,
      cloudUploads: cloudResult.cloudUploads,
      size: jsonBuffer.length,
      status: 'completed',
    });

    const stats = {
      products: (appData.products || []).length,
      customers: (appData.customers || []).length,
      invoices: (appData.invoices || []).length,
      vendors: (appData.vendors || []).length,
    };

    console.log(`[Backup] ✅ Completed: ${fileName} (${Math.round(jsonBuffer.length / 1024)}KB, ${cloudResult.successCount} cloud(s))`);

    // Send email notification for auto backups
    if (type === 'auto') {
      try {
        const user = await User.findById(appData.userId);
        if (user) {
          await sendBackupNotificationEmail({
            toEmail: process.env.ADMIN_RECOVERY_EMAIL,
            backupStats: stats,
            cloudUploads: cloudResult.cloudUploads,
          });
        }
      } catch (emailErr) {
        console.warn('[Backup] Email notification failed:', emailErr.message);
      }
    }

    return {
      ok: true,
      backupId: backup._id,
      fileName,
      size: jsonBuffer.length,
      cloudServices: cloudResult.services,
      stats,
    };
  } catch (error) {
    console.error(`[Backup] ❌ Failed for shop ${shopId}:`, error.message);
    return { ok: false, error: error.message };
  }
}

// ── Backup all shops ───────────────────────────────────────────────────────────
async function backupAllShops() {
  try {
    console.log(`[Backup] 🕐 Running scheduled backup - ${new Date().toISOString()}`);
    const shops = await AppData.find({}, 'shopId').lean();
    console.log(`[Backup] Found ${shops.length} shop(s) to backup`);

    for (const shop of shops) {
      await createBackup(shop.shopId, 'auto');
      // Small delay between shops to avoid rate limiting
      await new Promise(r => setTimeout(r, 1000));
    }

    console.log(`[Backup] ✅ Scheduled backup complete for ${shops.length} shop(s)`);
  } catch (error) {
    console.error('[Backup] ❌ Scheduled backup failed:', error.message);
  }
}

// ── Start the backup scheduler ─────────────────────────────────────────────────
function startBackupScheduler() {
  const cronExpr = process.env.BACKUP_CRON || '0 2 * * *'; // Default: 2 AM daily

  if (!cron.validate(cronExpr)) {
    console.error('[Backup] Invalid cron expression:', cronExpr);
    return;
  }

  if (scheduledTask) {
    scheduledTask.destroy();
  }

  scheduledTask = cron.schedule(cronExpr, backupAllShops, {
    timezone: 'Asia/Kolkata', // IST timezone
    scheduled: true,
  });

  console.log(`[Backup] ✅ Scheduler started. Cron: "${cronExpr}" (IST)`);
  console.log(`[Backup] Next backup: ${getNextBackupTime(cronExpr)}`);
}

// ── Stop the backup scheduler ──────────────────────────────────────────────────
function stopBackupScheduler() {
  if (scheduledTask) {
    scheduledTask.destroy();
    scheduledTask = null;
    console.log('[Backup] Scheduler stopped');
  }
}

// ── Helper: calculate next run time ───────────────────────────────────────────
function getNextBackupTime(cronExpr) {
  try {
    // Simple human-readable description
    const parts = cronExpr.split(' ');
    if (parts[0] === '0' && parts[2] === '*') {
      return `Daily at ${parts[1]}:00 IST`;
    }
    return `Custom schedule: ${cronExpr}`;
  } catch {
    return cronExpr;
  }
}

module.exports = { startBackupScheduler, stopBackupScheduler, createBackup, backupAllShops };
