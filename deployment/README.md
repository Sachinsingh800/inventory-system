# Margyn shared web deployment

The Render branch adds an entry point around the existing Inventory backend
and the pinned Listing backend. Render fetches the private Listing submodule
using the Git provider connected to the service.

Use these settings on `margyn-inventory-packing`:

| Render setting | Value |
| --- | --- |
| Branch | `codex/shared-web-deployment` |
| Build Command | `npm ci && npm ci --prefix listing-source` |
| Start Command | `node deployment/shared-web.mjs` |
| Health Check Path | `/api/packing/mobile/status` |

The service uses its existing `MONGO_URI`, `MONGODB_DB_NAME=margyn`,
`INVENTORY_PRODUCT_COLLECTION=inventory_products`, `MOBILE_PACKING_ENABLED=1`,
and `JWT_SECRET`. Listing uses the `products` collection. Inventory uses
`inventory_products`. Both connect to the same MongoDB database.

Configure the SHA-256 hashes of separate web service keys in
`LISTING_SERVICE_KEY_SHA256` and `INVENTORY_SERVICE_KEY_SHA256`. Keep the raw
keys in the respective web frontend server environments. The existing
packing routes use their original device or staff authentication.

After deployment, `/api/health` reports the database name. The Listing
gateway is mounted at `/api/shared-catalog`. Inventory continues to use
`/api`. Verify that both APIs reject anonymous writes and compare existing
records using the websites.
