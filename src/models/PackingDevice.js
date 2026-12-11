const mongoose = require('mongoose');

const packingDeviceSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 80 },
  inviteHash: { type: String, unique: true, sparse: true },
  inviteExpiresAt: { type: Date, expires: 0 },
  tokenHash: { type: String, unique: true, sparse: true },
  pairedAt: Date,
}, { timestamps: true });

module.exports = mongoose.model('PackingDevice', packingDeviceSchema);
