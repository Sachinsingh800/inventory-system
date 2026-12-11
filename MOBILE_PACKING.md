# Android Inventory scanner

Deploy the packing server as a Render Web Service. It uses the shared Inventory data and exposes the packing routes used by the Android app.

| Render variable | Value |
| --- | --- |
| `MONGO_URI` | Server-side connection string for the merged Atlas cluster |
| `MONGODB_DB_NAME` | `margyn` |
| `INVENTORY_PRODUCT_COLLECTION` | `inventory_products` |
| `JWT_SECRET` | A strong server-side signing secret, at least 32 characters |
| `MOBILE_PACKING_ENABLED` | `1` |

Build with `npm ci` and start with `npm run start:packing`. Set the health check path to `/api/packing/mobile/status`. Verify it returns `{"status":"ready"}`. A stock request without a device or staff credential should return 401. Build Margyn Android with `--dart-define=INVENTORY_API_ORIGIN=https://<service>.onrender.com`.

## Pair a phone

In an administrator environment with access to the merged database and the first three environment variables above, run `npm run packing:device -- invite "Packing phone" setup.png`. Open the PNG on another screen and scan it from **Inventory scanner → Scan setup QR**. The code is single-use and expires after 15 minutes. Treat the PNG as a temporary credential.

The existing Inventory administrator can also issue setup data through `POST /api/packing/devices/invite` with `{"label":"Packing phone"}`. Encode the returned `qr` string in the QR shown to the phone. Once paired, the phone can look up and pack Inventory labels.

Use `npm run packing:device -- list` to find a device ID. Run `npm run packing:device -- revoke <id>` to revoke it. The administrator API equivalent is `DELETE /api/packing/devices/<id>`.
