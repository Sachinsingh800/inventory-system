const { createHash, randomBytes } = require('node:crypto');
const PackingDevice = require('../models/PackingDevice');

const INVITE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const TOKEN_PATTERN = /^pk_[A-Za-z0-9_-]{43}$/;
const QR_PREFIX = 'margyn-packing:';
const INVITE_MS = 15 * 60 * 1000;

const enabled = () => process.env.MOBILE_PACKING_ENABLED === '1';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');

async function createInvite(label) {
  const invite = secret();
  const inviteExpiresAt = new Date(Date.now() + INVITE_MS);
  const device = await PackingDevice.create({
    label,
    inviteHash: hash(invite),
    inviteExpiresAt,
  });
  return { id: device.id, qr: QR_PREFIX + invite, expiresAt: inviteExpiresAt };
}

async function redeemInvite(invite) {
  if (typeof invite !== 'string' || !INVITE_PATTERN.test(invite)) return null;

  const token = 'pk_' + secret();
  const pairedAt = new Date();
  const device = await PackingDevice.findOneAndUpdate(
    { inviteHash: hash(invite), inviteExpiresAt: { $gt: pairedAt } },
    {
      $set: { tokenHash: hash(token), pairedAt },
      $unset: { inviteHash: '', inviteExpiresAt: '' },
    },
  );
  return device ? token : null;
}

async function hasDeviceToken(token) {
  return TOKEN_PATTERN.test(token) &&
    Boolean(await PackingDevice.exists({ tokenHash: hash(token) }));
}

function assertSharedDatabase(db, productsCollection) {
  if (db.databaseName !== 'margyn' || productsCollection !== 'inventory_products') {
    throw new Error('Mobile packing requires the shared margyn database and inventory_products collection.');
  }
}

module.exports = { enabled, createInvite, redeemInvite, hasDeviceToken, assertSharedDatabase };
