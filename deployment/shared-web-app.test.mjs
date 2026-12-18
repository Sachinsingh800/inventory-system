import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { createSharedWebApp } from "./shared-web-app.mjs";

test("web service keys are limited to their own API and mobile status remains public", async t => {
  const inventoryKey = "a".repeat(64);
  const listingKey = "b".repeat(64);
  const hash = key => createHash("sha256").update(key).digest("hex");
  const packing = express.Router();
  packing.get("/mobile/status", (_req, res) => res.json({ status: "ready" }));
  const inventory = express.Router();
  inventory.get("/products", (_req, res) => res.json({ collection: "inventory_products" }));
  const listing = express.Router();
  listing.get("/products", (_req, res) => res.json({ collection: "products" }));

  const server = createSharedWebApp({
    packing, inventory, listing, listingHash: hash(listingKey), inventoryHash: hash(inventoryKey),
    databaseStatus: () => ({ status: "ok", databaseName: "margyn" }),
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  assert.deepEqual(await (await fetch(base + "/api/packing/mobile/status")).json(), { status: "ready" });
  assert.equal((await (await fetch(base + "/api/health")).json()).databaseName, "margyn");

  assert.equal((await fetch(base + "/api/products")).status, 403);
  assert.equal((await fetch(base + "/api/shared-catalog/products", { method: "POST" })).status, 403);
  assert.equal((await fetch(base + "/api/shared-catalog/products", { headers: { "x-listing-service-key": inventoryKey } })).status, 403);
  assert.equal((await fetch(base + "/api/products", { headers: { "x-inventory-service-key": listingKey } })).status, 403);
  const stock = await fetch(base + "/api/products", { headers: { "x-inventory-service-key": inventoryKey } });
  const catalog = await fetch(base + "/api/shared-catalog/products", { headers: { "x-listing-service-key": listingKey } });
  assert.deepEqual(await stock.json(), { collection: "inventory_products" });
  assert.deepEqual(await catalog.json(), { collection: "products" });
});

test("paired phones can look up one shipment and cannot list or change shipments", async t => {
  const token = "pk_" + "t".repeat(43);
  const record = { awb: "VL0086231565555", items: [{ product: { fields: {
    productName: "Phone case", image1: "https://example.com/case.png",
  } } }] };
  let paired = true;
  let reads = 0;
  const server = createSharedWebApp({
    packing: express.Router(), inventory: express.Router(), listing: express.Router(),
    databaseStatus: () => ({ status: "ok", databaseName: "margyn" }),
    hasDeviceToken: async candidate => paired && candidate === token,
    findShipment: async awb => {
      reads++;
      return awb === record.awb ? record : null;
    },
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api/mobile";
  const shipments = base + "/claim-shipments";
  const detail = shipments + "/" + record.awb.toLowerCase();
  const headers = { Authorization: "Bearer " + token };
  assert.equal((await (await fetch(base + "/health")).json()).status, "ok");
  assert.equal((await fetch(detail)).status, 401);
  assert.equal((await fetch(shipments, { headers })).status, 404);
  assert.equal((await fetch(detail, { headers, method: "PATCH" })).status, 404);
  assert.equal((await fetch(shipments + "/bad-awb", { headers })).status, 400);
  assert.equal(reads, 0);
  const response = await fetch(detail, { headers });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { record });
  assert.equal((await fetch(shipments + "/1490844302661141", { headers })).status, 404);
  paired = false;
  assert.equal((await fetch(detail, { headers })).status, 401);
  assert.equal(reads, 2);
});
