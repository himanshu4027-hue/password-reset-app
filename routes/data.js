const express = require('express');
const router = express.Router();
const AppData = require('../models/AppData');
const { authenticate } = require('../middleware/auth');

// All data routes require authentication
router.use(authenticate);

// ── GET /api/data ─────────────────────────────────────────────────────────────
// Load all app data for the shop
router.get('/', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const appData = await AppData.findOne({ shopId });

    if (!appData) {
      return res.json({ ok: true, data: null, message: 'No cloud data found. Using local data.' });
    }

    res.json({
      ok: true,
      data: {
        products: appData.products || [],
        customers: appData.customers || [],
        invoices: appData.invoices || [],
        deletedInvoices: appData.deletedInvoices || [],
        vendors: appData.vendors || [],
        promotions: appData.promotions || [],
        settings: appData.settings || {},
      },
      lastSyncedAt: appData.lastSyncedAt,
      message: 'Data loaded from cloud / क्लाउड से डेटा लोड हुआ',
    });
  } catch (error) {
    console.error('[Data] GET error:', error);
    res.status(500).json({ ok: false, message: 'Failed to load data from cloud.' });
  }
});

// ── POST /api/data ────────────────────────────────────────────────────────────
// Save/sync all app data to cloud
router.post('/', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const {
      products = [],
      customers = [],
      invoices = [],
      deletedInvoices = [],
      vendors = [],
      promotions = [],
      settings = {},
    } = req.body;

    const appData = await AppData.findOneAndUpdate(
      { shopId },
      {
        shopId,
        userId: req.userId,
        products,
        customers,
        invoices,
        deletedInvoices,
        vendors,
        promotions,
        settings,
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      },
      { upsert: true, new: true, runValidators: true }
    );

    res.json({
      ok: true,
      message: `Data synced to cloud! / क्लाउड में सिंक हुआ! (${invoices.length} bills, ${customers.length} customers, ${products.length} products)`,
      lastSyncedAt: appData.lastSyncedAt,
    });
  } catch (error) {
    console.error('[Data] POST error:', error);
    res.status(500).json({ ok: false, message: 'Failed to save data to cloud.' });
  }
});

// ── PATCH /api/data ───────────────────────────────────────────────────────────
// Partial update (merge specific collections)
router.patch('/', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    const allowedKeys = ['products', 'customers', 'invoices', 'deletedInvoices', 'vendors', 'promotions', 'settings'];
    const updateFields = {};

    for (const key of allowedKeys) {
      if (req.body[key] !== undefined) {
        updateFields[key] = req.body[key];
      }
    }

    updateFields.lastSyncedAt = new Date();
    updateFields.updatedAt = new Date();

    const appData = await AppData.findOneAndUpdate(
      { shopId },
      { $set: updateFields },
      { upsert: true, new: true }
    );

    res.json({
      ok: true,
      message: 'Partial sync complete / आंशिक सिंक पूर्ण',
      lastSyncedAt: appData.lastSyncedAt,
      updatedKeys: Object.keys(updateFields).filter(k => k !== 'lastSyncedAt' && k !== 'updatedAt'),
    });
  } catch (error) {
    console.error('[Data] PATCH error:', error);
    res.status(500).json({ ok: false, message: 'Partial update failed.' });
  }
});

// ── DELETE /api/data ──────────────────────────────────────────────────────────
// Clear all cloud data for this shop
router.delete('/', async (req, res) => {
  try {
    const shopId = `shop_${req.userId}`;
    await AppData.findOneAndDelete({ shopId });
    res.json({ ok: true, message: 'Cloud data cleared. / क्लाउड डेटा साफ़ हुआ।' });
  } catch (error) {
    console.error('[Data] DELETE error:', error);
    res.status(500).json({ ok: false, message: 'Failed to clear cloud data.' });
  }
});

module.exports = router;
