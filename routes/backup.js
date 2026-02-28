const express = require('express');
const router = express.Router();
const AppData = require('../models/AppData');
const Backup = require('../models/Backup');
const { authenticate } = require('../middleware/auth');
const { createBackup } = require('../utils/backupScheduler');
const { uploadToAllClouds } = require('../utils/cloudStorage');

router.use(authenticate);

// ── POST /api/backup/manual ───────────────────────────────────────────────────
// Trigger a manual backup for this shop
router.post('/manual', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const result = await createBackup(shopId, 'manual');

    if (!result) {
      return res.status(404).json({ ok: false, message: 'No data to backup. Sync your data first.' });
    }

    if (!result.ok) {
      return res.status(500).json({ ok: false, message: result.error });
    }

    res.json({
      ok: true,
      message: `Backup created! ${result.cloudServices.length > 0 ? `Uploaded to: ${result.cloudServices.join(', ')}` : 'Saved to MongoDB.'}`,
      backup: {
        id: result.backupId,
        fileName: result.fileName,
        size: result.size,
        cloudServices: result.cloudServices,
        stats: result.stats,
      },
    });
  } catch (error) {
    console.error('[Backup] Manual backup error:', error);
    res.status(500).json({ ok: false, message: 'Backup failed: ' + error.message });
  }
});

// ── GET /api/backup/list ──────────────────────────────────────────────────────
// List recent backups
router.get('/list', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const backups = await Backup.find({ shopId })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('-dataSnapshot') // Exclude large data field
      .lean();

    res.json({
      ok: true,
      backups: backups.map(b => ({
        id: b._id,
        fileName: b.fileName,
        type: b.type,
        size: b.size,
        status: b.status,
        cloudServices: Object.keys(b.cloudUploads || {}).filter(k => b.cloudUploads[k]?.fileId),
        createdAt: b.createdAt,
      })),
      total: backups.length,
    });
  } catch (error) {
    console.error('[Backup] List error:', error);
    res.status(500).json({ ok: false, message: 'Failed to load backup list.' });
  }
});

// ── GET /api/backup/:id/download ──────────────────────────────────────────────
// Download a specific backup as JSON
router.get('/:id/download', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const backup = await Backup.findOne({ _id: req.params.id, shopId });

    if (!backup) {
      return res.status(404).json({ ok: false, message: 'Backup not found.' });
    }

    const jsonStr = JSON.stringify(backup.dataSnapshot, null, 2);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${backup.fileName}"`);
    res.setHeader('Content-Length', Buffer.byteLength(jsonStr));
    res.send(jsonStr);
  } catch (error) {
    console.error('[Backup] Download error:', error);
    res.status(500).json({ ok: false, message: 'Download failed.' });
  }
});

// ── POST /api/backup/:id/restore ──────────────────────────────────────────────
// Restore from a specific backup
router.post('/:id/restore', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const backup = await Backup.findOne({ _id: req.params.id, shopId });

    if (!backup || !backup.dataSnapshot) {
      return res.status(404).json({ ok: false, message: 'Backup not found or empty.' });
    }

    // Create a pre-restore backup first
    await createBackup(shopId, 'pre-restore');

    // Restore the data
    const snapshot = backup.dataSnapshot;
    await AppData.findOneAndUpdate(
      { shopId },
      {
        shopId,
        userId: req.userId,
        products: snapshot.products || [],
        customers: snapshot.customers || [],
        invoices: snapshot.invoices || [],
        deletedInvoices: snapshot.deletedInvoices || [],
        vendors: snapshot.vendors || [],
        promotions: snapshot.promotions || [],
        settings: snapshot.settings || {},
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      },
      { upsert: true, new: true }
    );

    res.json({
      ok: true,
      message: `✅ Restored from backup: ${backup.fileName}. Previous data saved as pre-restore backup.`,
    });
  } catch (error) {
    console.error('[Backup] Restore error:', error);
    res.status(500).json({ ok: false, message: 'Restore failed: ' + error.message });
  }
});

// ── POST /api/backup/upload-to-cloud ──────────────────────────────────────────
// Upload current data to all configured cloud services
router.post('/upload-to-cloud', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const appData = await AppData.findOne({ shopId });

    if (!appData) {
      return res.status(404).json({ ok: false, message: 'No data found. Sync your data first.' });
    }

    const dateStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `mahamaya_backup_${shopId}_${dateStr}.json`;
    const snapshot = {
      products: appData.products,
      customers: appData.customers,
      invoices: appData.invoices,
      deletedInvoices: appData.deletedInvoices,
      vendors: appData.vendors,
      promotions: appData.promotions,
      settings: appData.settings,
    };

    const result = await uploadToAllClouds(JSON.stringify(snapshot, null, 2), fileName);

    res.json({
      ok: true,
      message: result.successCount > 0
        ? `✅ Uploaded to ${result.successCount} cloud service(s): ${result.services.join(', ')}`
        : '⚠️ No cloud services configured. Add credentials in .env file.',
      cloudUploads: result.cloudUploads,
      services: result.services,
    });
  } catch (error) {
    console.error('[Backup] Cloud upload error:', error);
    res.status(500).json({ ok: false, message: 'Cloud upload failed: ' + error.message });
  }
});

module.exports = router;
