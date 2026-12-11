require('dotenv').config({ quiet: true });

const { writeFile } = require('node:fs/promises');
const mongoose = require('mongoose');
const QRCode = require('qrcode');
const PackingDevice = require('../src/models/PackingDevice');
const Product = require('../src/models/Product');
const { createInvite, assertSharedDatabase } = require('../src/services/packing-devices');

async function main() {
  const [action, value, path] = process.argv.slice(2);
  const label = value?.trim();
  if (!(action === 'list' || (action === 'invite' && label && label.length <= 80) ||
      (action === 'revoke' && mongoose.isValidObjectId(value)))) {
    console.error('Usage: npm run packing:device -- invite "Phone name" [qr.png] | list | revoke <id>');
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGODB_DB_NAME || undefined });
  const db = mongoose.connection.db;
  assertSharedDatabase(db, Product.collection.name);
  const products = await db.listCollections({ name: Product.collection.name }, {
    nameOnly: true, authorizedCollections: true,
  }).hasNext();
  if (!products) throw new Error('Inventory product collection missing');
  await PackingDevice.init();

  if (action === 'list') {
    const devices = await PackingDevice.find({}, 'label pairedAt inviteExpiresAt').sort('label').lean();
    console.table(devices.map((device) => ({
      id: String(device._id),
      label: device.label,
      state: device.pairedAt ? 'Paired' : 'Invite expires ' + device.inviteExpiresAt.toISOString(),
    })));
  } else if (action === 'revoke') {
    const { deletedCount } = await PackingDevice.deleteOne({ _id: value });
    console.log(deletedCount ? 'Device revoked.' : 'Device not found.');
  } else {
    const { id, qr, expiresAt } = await createInvite(label);
    try {
      if (path) {
        await writeFile(path, await QRCode.toBuffer(qr), { flag: 'wx' });
        console.log('Setup QR saved to ' + path);
      } else {
        console.log(await QRCode.toString(qr, { type: 'terminal', small: true }));
      }
    } catch (error) {
      await PackingDevice.deleteOne({ _id: id, pairedAt: { $exists: false } });
      throw error;
    }
    console.log('Device ' + id + '. Setup QR expires at ' + expiresAt.toISOString());
  }
}

main()
  .catch(() => {
    console.error('Packing device command failed. Check the shared MongoDB settings and QR file path.');
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
