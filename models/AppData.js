const mongoose = require('mongoose');

// Store entire app data as a single document per shop
// This mirrors the frontend AppData type exactly
const AppDataSchema = new mongoose.Schema({
  shopId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  products: { type: mongoose.Schema.Types.Mixed, default: [] },
  customers: { type: mongoose.Schema.Types.Mixed, default: [] },
  invoices: { type: mongoose.Schema.Types.Mixed, default: [] },
  deletedInvoices: { type: mongoose.Schema.Types.Mixed, default: [] },
  vendors: { type: mongoose.Schema.Types.Mixed, default: [] },
  promotions: { type: mongoose.Schema.Types.Mixed, default: [] },
  settings: { type: mongoose.Schema.Types.Mixed, default: {} },
  // authUser excluded - stored in User model
  dataVersion: { type: Number, default: 1 },
  lastSyncedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

AppDataSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  this.lastSyncedAt = new Date();
  next();
});

module.exports = mongoose.model('AppData', AppDataSchema);
