const { Router } = require('express');
const auth = require('../middlewares/auth.middleware');
const { register, login } = require('../controllers/auth.controller');
const mobilePacking = require('../services/packing-devices');

const router = Router();

router.post('/register', (req, res, next) => {
  if (process.env.INVENTORY_SERVICE_KEY_SHA256 || mobilePacking.enabled()) {
    return auth(['ADMIN'])(req, res, next);
  }
  next();
}, register);
router.post('/login', login);

module.exports = router;
