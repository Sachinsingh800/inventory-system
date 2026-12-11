const jwt = require('jsonwebtoken');
const { createHash, timingSafeEqual } = require('node:crypto');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret';

const auth = (allowedRoles = []) => {
  return (req, res, next) => {
    const serviceKey = req.get('x-inventory-service-key');
    if (serviceKey !== undefined) {
      const configuredHash = process.env.INVENTORY_SERVICE_KEY_SHA256 || '';
      if (!/^[a-f0-9]{64}$/i.test(configuredHash) || !/^[a-f0-9]{64}$/i.test(serviceKey) ||
          !timingSafeEqual(createHash('sha256').update(serviceKey).digest(), Buffer.from(configuredHash, 'hex'))) {
        return res.status(401).json({ message: 'Inventory connection was not recognized' });
      }
      if (allowedRoles.length && !allowedRoles.includes('ADMIN')) {
        return res.status(403).json({ message: 'Forbidden: insufficient role' });
      }
      req.user = { role: 'ADMIN' };
      return next();
    }

    const authHeader = req.headers.authorization || '';

    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];

    try {
      const decoded = jwt.verify(token, JWT_SECRET);

      req.user = {
        id: decoded.userId,
        role: decoded.role,
      };

      if (allowedRoles.length > 0 && !allowedRoles.includes(decoded.role)) {
        return res.status(403).json({ message: 'Forbidden: insufficient role' });
      }

      next();
    } catch (err) {
      console.error('Auth error:', err);
      return res.status(401).json({ message: 'Invalid or expired token' });
    }
  };
};

module.exports = auth;