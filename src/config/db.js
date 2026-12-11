const mongoose = require('mongoose');
const Barcode = require('../models/Barcode');
const Product = require('../models/Product');
const Inventory = require('../models/Inventory');
const PrintingJob = require('../models/PrintingJob');
const PackingDevice = require('../models/PackingDevice');
const mobilePacking = require('../services/packing-devices');

const MONGO_URI = process.env.MONGO_URI;

const connectDB = async () => {
  try {
    if (mobilePacking.enabled() && (process.env.JWT_SECRET || '').length < 32) {
      throw new Error('Configure JWT_SECRET before enabling mobile packing.');
    }
    const dbName = process.env.MONGODB_DB_NAME || undefined;
    await mongoose.connect(MONGO_URI, { dbName });
    const db = mongoose.connection.db;
    if (mobilePacking.enabled()) mobilePacking.assertSharedDatabase(db, Product.collection.name);
    const sharedProducts = await db.listCollections({ name: 'inventory_products' }, {
      nameOnly: true, authorizedCollections: true,
    }).hasNext();
    if (sharedProducts !== (Product.collection.name === 'inventory_products')) {
      throw new Error('The Inventory product collection setting does not match the database layout.');
    }
    // Do not accept traffic until the uniqueness rules that protect exact
    // barcode batches have been created. In particular, a printing job may
    // have only one label at each sequence number.
    await Promise.all([
      Barcode.init(),
      Inventory.init(),
      PrintingJob.init(),
      ...(mobilePacking.enabled() ? [PackingDevice.init()] : []),
    ]);
    console.log('MongoDB connected');
  } catch (err) {
    console.error('DB connection error', err);
    process.exit(1);
  }
};

module.exports = { connectDB };
