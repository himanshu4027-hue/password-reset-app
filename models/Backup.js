const mongoose = require('mongoose');

const BackupSchema = new mongoose.Schema({
  shopId: { type: String, required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  fileName: { type: String, required: true },
  type: {
    type: String,
    enum: ['auto', 'manual', 'pre-restore'],
    default: 'auto',
  },
  dataSnapshot: { type: mongoose.Schema.Types.Mixed },
  cloudUploads: {
    googleDrive: { fileId: String, url: String, uploadedAt: Date },
    dropbox: { fileId: String, url: String, uploadedAt: Date },
    backblaze: { fileId: String, url: String, uploadedAt: Date },
  },
  size: Number, // bytes
  status: {
    type: String,
    enum: ['pending', 'completed', 'failed'],
    default: 'completed',
  },
  createdAt: { type: Date, default: Date.now },
});

// Keep only last 30 backups per shop (auto-cleanup)
BackupSchema.post('save', async function () {
  const Backup = this.constructor;
  const count = await Backup.countDocuments({ shopId: this.shopId });
  if (count > 30) {
    const oldest = await Backup.find({ shopId: this.shopId })
      .sort({ createdAt: 1 })
      .limit(count - 30)
      .select('_id');
    await Backup.deleteMany({ _id: { $in: oldest.map(b => b._id) } });
  }
});

module.exports = mongoose.model('Backup', BackupSchema);
