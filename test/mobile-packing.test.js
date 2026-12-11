const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const Barcode = require('../src/models/Barcode');
const Inventory = require('../src/models/Inventory');
const PackingDevice = require('../src/models/PackingDevice');
const packing = require('../src/routes/packing.routes');
const { createInvite, assertSharedDatabase } = require('../src/services/packing-devices');

test('requires the merged database and Inventory collection', () => {
  assert.doesNotThrow(() => assertSharedDatabase({ databaseName: 'margyn' }, 'inventory_products'));
  assert.throws(() => assertSharedDatabase({ databaseName: 'margyn' }, 'products'));
  assert.throws(() => assertSharedDatabase({ databaseName: 'inventory_system' }, 'inventory_products'));
});

test('a setup QR pairs once and only a paired phone can pack a label', async (t) => {
  process.env.MOBILE_PACKING_ENABLED = '1';
  t.after(() => delete process.env.MOBILE_PACKING_ENABLED);
  let device;
  t.mock.method(PackingDevice, 'create', async (value) => {
    device = { ...value, id: 'fixture-device' };
    return device;
  });
  t.mock.method(PackingDevice, 'findOneAndUpdate', async (query, update) => {
    if (device.inviteHash !== query.inviteHash ||
        device.inviteExpiresAt <= query.inviteExpiresAt.$gt) return null;
    delete device.inviteHash;
    delete device.inviteExpiresAt;
    Object.assign(device, update.$set);
    return device;
  });
  t.mock.method(PackingDevice, 'exists', async (query) => (
    device?.tokenHash === query.tokenHash
  ));

  const item = { _id: 'barcode-fixture', code: 'PR-168-5C36C750C1', productId: 'product-fixture', designCode: '168', status: 'AVAILABLE' };
  let quantity = 1;
  const product = { _id: item.productId, name: 'iPhone case', skuBase: 'PHONE-11' };
  t.mock.method(Barcode, 'findOne', () => ({
    populate: async () => ({ ...item, productId: product }),
  }));
  t.mock.method(Inventory, 'findOne', async () => ({ quantity, minThreshold: 0 }));
  t.mock.method(mongoose, 'startSession', async () => ({
    withTransaction: async (callback) => {
      const previousStatus = item.status;
      const previousQuantity = quantity;
      try {
        await callback();
      } catch (error) {
        item.status = previousStatus;
        quantity = previousQuantity;
        throw error;
      }
    },
    endSession: async () => {},
  }));
  t.mock.method(Barcode, 'findOneAndUpdate', async ({ status }) => {
    if (item.status !== status) return null;
    item.status = 'USED';
    return item;
  });
  t.mock.method(Barcode, 'exists', () => ({ session: async () => true }));
  t.mock.method(Barcode, 'countDocuments', () => ({ session: async () => 0 }));
  t.mock.method(Inventory, 'findOneAndUpdate', async (_query, update) => {
    if (update.$inc) {
      if (quantity === 0) return null;
      quantity += update.$inc.quantity;
    }
    return { _id: 'stock-fixture', quantity };
  });

  const app = express().use(express.json()).use('/api/packing', packing);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => server.close());
  const post = (path, body, token) => fetch(
    'http://127.0.0.1:' + server.address().port + '/api/packing/' + path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    },
  );
  const barcode = { code: item.code };
  assert.equal((await post('scan', barcode)).status, 401);
  const { qr } = await createInvite('Fixture phone');
  const invite = qr.slice('margyn-packing:'.length);
  assert.notEqual(device.inviteHash, invite);
  const pair = await post('pair', { invite });
  assert.equal(pair.status, 200);
  const { token } = await pair.json();
  assert.notEqual(device.tokenHash, token);
  assert.equal((await post('pair', { invite })).status, 401);
  assert.equal((await post('lookup', { code: { $ne: '' } }, token)).status, 400);
  const lookup = await post('lookup', barcode, token);
  assert.equal((await lookup.json()).product.name, 'iPhone case');
  assert.equal(quantity, 1);
  const pack = await post('scan', barcode, token);
  assert.equal(pack.status, 200);
  assert.equal((await pack.json()).inventory.quantity, 0);
  assert.equal((await post('scan', barcode, token)).status, 400);
  assert.equal(quantity, 0);
  item.status = 'AVAILABLE';
  assert.equal((await post('scan', barcode, token)).status, 400);
  assert.equal(item.status, 'AVAILABLE');
  device = null;
  assert.equal((await post('lookup', barcode, token)).status, 401);
});
