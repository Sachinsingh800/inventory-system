// routes/packing.routes.js
const { Router } = require('express');
const { isValidObjectId } = require('mongoose');
const auth = require('../middlewares/auth.middleware');
const { scanBarcode, lookupBarcode } = require('../controllers/packing.controller');
const PackingDevice = require('../models/PackingDevice');
const mobilePacking = require('../services/packing-devices');

const router = Router();
const staff = auth(['ADMIN', 'PACKER']);
const admin = auth(['ADMIN']);

async function packingAccess(req, res, next) {
  const authorization = req.get('authorization') || '';
  if (!authorization.startsWith('Bearer pk_')) return staff(req, res, next);
  if (!mobilePacking.enabled()) {
    return res.status(503).json({ message: 'Mobile packing is temporarily unavailable.' });
  }
  if (!await mobilePacking.hasDeviceToken(authorization.slice('Bearer '.length))) {
    return res.status(401).json({ message: 'Pair this phone to Inventory again.' });
  }
  next();
}

function mobileOnly(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (!mobilePacking.enabled()) {
    return res.status(503).json({ message: 'Mobile packing is temporarily unavailable.' });
  }
  next();
}

router.get('/mobile/status', mobileOnly, (_req, res) => res.json({ status: 'ready' }));
router.post('/pair', mobileOnly, async (req, res) => {
  const token = await mobilePacking.redeemInvite(req.body?.invite);
  if (!token) {
    return res.status(401).json({ message: 'This setup QR expired or was used. Ask for a new code.' });
  }
  res.json({ token });
});

router.post('/devices/invite', mobileOnly, admin, async (req, res) => {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
  if (!label || label.length > 80) {
    return res.status(400).json({ message: 'Enter a phone name up to 80 characters.' });
  }
  res.status(201).json(await mobilePacking.createInvite(label));
});

router.get('/devices/:id/status', mobileOnly, admin, async (req, res) => {
  if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
  const device = await PackingDevice.findById(req.params.id, 'pairedAt inviteExpiresAt').lean();
  const status = device?.pairedAt ? 'paired' : device?.inviteExpiresAt > new Date() ? 'pending' : 'expired';
  return res.json({ status });
});

router.delete('/devices/:id', mobileOnly, admin, async (req, res) => {
  if (!isValidObjectId(req.params.id)) return res.sendStatus(404);
  const { deletedCount } = await PackingDevice.deleteOne({ _id: req.params.id });
  return res.sendStatus(deletedCount ? 204 : 404);
});

router.post('/lookup', packingAccess, lookupBarcode);
router.post('/scan', packingAccess, scanBarcode);

module.exports = router;
