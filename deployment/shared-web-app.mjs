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

export function createSharedWebApp({ packing, inventory, listing, listingHash, inventoryHash, databaseStatus }) {
  const app = express();
  app.use(helmet());

  app.get("/api/health", (_req, res) => {
    const status = databaseStatus();
    return res.set("Cache-Control", "no-store").status(status.databaseName ? 200 : 503).json(status);
  });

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
