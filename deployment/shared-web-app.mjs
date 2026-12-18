import { createHash, timingSafeEqual } from "node:crypto";
import express from "express";
import helmet from "helmet";

function serviceAccess(header, hash) {
  const expected = /^[a-f0-9]{64}$/i.test(hash || "") ? Buffer.from(hash, "hex") : null;
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const key = req.get(header) || "";
    if (!expected) return res.status(503).json({ message: "The web connection is not configured." });
    if (!/^[a-f0-9]{64}$/i.test(key) || !timingSafeEqual(expected, createHash("sha256").update(key).digest())) {
      return res.status(403).json({ message: "The web connection was not recognized." });
    }
    next();
  };
}

function missing(_req, res) {
  return res.status(404).json({ message: "Route not found." });
}

const awbPattern = /^(?=[A-Z0-9]{8,32}$)[A-Z0-9]*\d{6,}[A-Z0-9]*$/;

export function createSharedWebApp({
  packing, inventory, listing, listingHash, inventoryHash, databaseStatus, hasDeviceToken, findShipment,
}) {
  const app = express();
  app.use(helmet());

  const health = (_req, res) => {
    const status = databaseStatus();
    return res.set("Cache-Control", "no-store").status(status.databaseName ? 200 : 503).json(status);
  };
  app.get("/api/health", health);

  const mobile = express.Router();
  mobile.get("/health", health);
  mobile.get("/claim-shipments/:awb", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const token = /^Bearer (pk_[A-Za-z0-9_-]{43})$/i.exec(req.get("Authorization") || "")?.[1];
    if (!token || !await hasDeviceToken(token)) {
      return res.status(401).json({ message: "Pair this phone to view shipment details." });
    }
    const awb = req.params.awb.replace(/\s/g, "").toUpperCase();
    if (!awbPattern.test(awb)) {
      return res.status(400).json({ message: "Enter a valid AWB number." });
    }
    const record = await findShipment(awb);
    return record ? res.json({ record }) :
      res.status(404).json({ message: "This AWB is not saved in the shared database." });
  });
  mobile.use(missing);
  mobile.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof URIError) return res.status(400).json({ message: "Enter a valid AWB number." });
    console.error("Mobile shipment request failed:", error.name);
    return res.status(503).json({ message: "The shared shipment database is temporarily unavailable." });
  });
  app.use("/api/mobile", mobile);

  const packingApi = express.Router();
  packingApi.use(express.json({ limit: "8kb" }), packing, missing);
  packingApi.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if ([400, 413].includes(error.status)) {
      return res.status(error.status).json({ message: "Invalid packing request." });
    }
    console.error("Packing request failed:", error.name);
    return res.status(500).json({ message: "Packing service is temporarily unavailable." });
  });
  app.use("/api/packing", packingApi);

  app.use("/api/shared-catalog", serviceAccess("x-listing-service-key", listingHash), listing, missing);
  app.use("/api", serviceAccess("x-inventory-service-key", inventoryHash), express.json(), inventory, missing);
  return app;
}
