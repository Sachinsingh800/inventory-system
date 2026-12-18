import { createRequire } from "node:module";
import express from "express";
import listingMongo from "../listing-source/node_modules/mongoose/index.js";
import multer from "../listing-source/node_modules/multer/index.js";
import Product from "../listing-source/src/models/Product.mjs";
import Charm from "../listing-source/src/models/Charm.mjs";
import GeneralProduct from "../listing-source/src/models/GeneralProduct.mjs";
import products from "../listing-source/src/routes/products.mjs";
import designs from "../listing-source/src/routes/designs.mjs";
import charms from "../listing-source/src/routes/charms.mjs";
import generalProducts from "../listing-source/src/routes/general-products.mjs";
import claimProducts from "../listing-source/src/routes/claim-products.mjs";
import { createClaimShipmentsRouter } from "../listing-source/src/routes/claim-shipments.mjs";
import { findClaimProducts } from "../listing-source/src/services/claim-products.mjs";
import { createSharedWebApp } from "./shared-web-app.mjs";

const require = createRequire(import.meta.url);
const inventoryMongo = require("mongoose");
const databaseName = "margyn";
const uri = process.env.MONGO_URI;

function databaseStatus() {
  const connected = [inventoryMongo, listingMongo].every(client => client.connection.readyState === 1);
  return connected ? { status: "ok", databaseName } : { status: "unavailable" };
}

function shipmentCollection() {
  if (listingMongo.connection.readyState !== 1) throw new Error("Database unavailable");
  return listingMongo.connection.db.collection("claim_shipments");
}

function inventoryRouter() {
  const router = express.Router();
  const routes = {
    auth: "auth", categories: "category", products: "product", inventory: "inventory",
    "purchase-orders": "purchase", "printing-jobs": "printing", barcodes: "barcode",
    dashboard: "dashboard", "product-designs": "productDesign",
  };
  for (const [resource, filename] of Object.entries(routes)) {
    router.use("/" + resource, require("../src/routes/" + filename + ".routes.js"));
  }
  const auth = require("../src/middlewares/auth.middleware.js");
  router.get("/desktop-access", auth(["ADMIN"]), (_req, res) => res.sendStatus(204));
  return router;
}

function listingRouter() {
  const router = express.Router();
  router.use(express.json({ limit: "2mb" }));
  router.get("/health", (_req, res) => {
    const status = databaseStatus();
    return res.status(status.databaseName ? 200 : 503).json(status);
  });
  router.use("/products", products);
  router.use("/designs", designs);
  router.use("/charms", charms);
  router.use("/general-products", generalProducts);
  router.use("/claim-products", claimProducts);
  router.use("/claim-shipments", createClaimShipmentsRouter({
    getCollection: shipmentCollection,
    findMatches: skus => findClaimProducts({ Product, Charm, GeneralProduct }, skus),
  }));
  router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof multer.MulterError) {
      const message = error.code === "LIMIT_FILE_SIZE"
        ? "The spreadsheet must be 15 MB or smaller." : "Invalid spreadsheet upload.";
      return res.status(400).json({ success: false, message });
    }
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "A duplicate product value was detected.", fields: error.keyValue || {} });
    }
    if (error.name === "ValidationError" || error.name === "CastError") {
      return res.status(400).json({ success: false, message: error.message });
    }
    if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Listing request failed:", error.name);
    const unavailable = /^(?:MongoServerSelectionError|MongoNetworkError)$/.test(error.name);
    return res.status(unavailable ? 503 : 500).json({
      success: false,
      message: unavailable ? "MongoDB is currently unavailable." : "The Listing request could not be completed.",
    });
  });
  return router;
}

async function start() {
  if (!uri || process.env.MONGODB_DB_NAME !== databaseName ||
      process.env.INVENTORY_PRODUCT_COLLECTION !== "inventory_products" ||
      process.env.MOBILE_PACKING_ENABLED !== "1") {
    throw new Error("Configure the existing shared Margyn database before deploying.");
  }

  // Both applications keep their own models and indexes on the same database.
  // Check its layout before the Inventory startup routine initializes indexes.
  listingMongo.set("strictQuery", true);
  await listingMongo.connect(uri, {
    dbName: databaseName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10_000,
  });
  const collections = await listingMongo.connection.db.listCollections(
    { name: { $in: ["products", "inventory_products"] } },
    { nameOnly: true, authorizedCollections: true },
  ).toArray();
  if (collections.length !== 2) throw new Error("Shared Listing and Inventory collections are required.");

  const { connectDB } = require("../src/config/db.js");
  const { hasDeviceToken } = require("../src/services/packing-devices.js");
  await connectDB();
  const app = createSharedWebApp({
    packing: require("../src/routes/packing.routes.js"),
    inventory: inventoryRouter(),
    listing: listingRouter(),
    listingHash: process.env.LISTING_SERVICE_KEY_SHA256,
    inventoryHash: process.env.INVENTORY_SERVICE_KEY_SHA256,
    databaseStatus,
    hasDeviceToken,
    findShipment: awb => shipmentCollection().findOne({ _id: awb }, {
      projection: {
        _id: 0, awb: 1, importedAt: 1, "items.sku": 1, "items.orderNumber": 1,
        "items.quantity": 1, "items.status": 1, "items.name": 1, "items.product.fields": 1,
      },
      maxTimeMS: 5_000,
    }),
  });
  const server = app.listen(process.env.PORT || 5000, "0.0.0.0", () => {
    console.log("Margyn shared web service ready.");
  });
  process.once("SIGTERM", () => {
    server.close(async () => {
      await Promise.allSettled([listingMongo.disconnect(), inventoryMongo.disconnect()]);
      process.exit(0);
    });
  });
}

start().catch(async error => {
  console.error("Shared web service did not start:", error.name, error.code || "");
  await Promise.allSettled([listingMongo.disconnect(), inventoryMongo.disconnect()]);
  process.exitCode = 1;
});
