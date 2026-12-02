# Firebase setup

The storefront now uses Firebase Authentication, Cloud Firestore, Cloud Storage, and a Firebase HTTPS Function for protected order/admin operations. MySQL is no longer used by the app. `database/laragon.sql` remains the source schema for the optional one-time migration.

## Project setup

1. Create the Firebase project `nike-store-marvshehe-2026` and create the Firestore database in `asia-southeast1` (Singapore).
2. In Authentication, enable Email/Password. Create the default Storage bucket.
3. Register a Web App in Project settings. Copy its public web configuration into `js/firebase-config.js` (`apiKey`, `messagingSenderId`, and `appId`). These web settings are public; never put service-account keys or payment/email secrets in this file.
4. Install dependencies with `npm install` and `npm --prefix functions install`.
5. Run `npx firebase login`, then start local emulators with `npm run dev`. The app opens at `http://127.0.0.1:5000`; local Auth, Firestore, Functions, and Storage are isolated from production.
6. To deploy, use `npm run deploy`. Firebase Cloud Functions deployment requires a project on the Blaze plan and may incur charges. Review Firebase pricing and enable billing yourself before deploying; this project setup does not enable billing.

The Functions API recalculates order totals from Firestore product prices, checks stock, requires Firebase ID tokens, and enforces administrator custom claims. Firestore and Storage client rules do not allow direct order/product writes. PayMongo and Resend secret keys are configured only as Firebase Functions secrets:

```powershell
npx firebase functions:secrets:set PAYMONGO_SECRET_KEY
npx firebase functions:secrets:set RESEND_API_KEY
```

Set `RESEND_SENDER_EMAIL` and `RESEND_SENDER_NAME` in a local `functions/.env.nike-store-marvshehe-2026` file. Use a verified Resend sender. Do not commit any secret values. COD receipts are sent after an order is saved; GCash receipts are sent after an administrator verifies payment and marks the order paid.

## Data migration

`database/laragon.sql` creates the MySQL schema and seeds ten products. If the existing MySQL database is reachable, migrate its products, users, orders, and daily-sales data after Firebase is configured:

1. Add the source MySQL settings (`DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, and `DB_PASSWORD`) to the ignored root `.env` file.
2. Authenticate Firebase Admin locally with Application Default Credentials or set `GOOGLE_APPLICATION_CREDENTIALS` to a local service-account file. Do not put that file in the repository.
3. Run `npm --prefix functions run migrate-mysql -- --apply`.

The migration script refuses to overwrite a non-empty Firestore database and writes a migration marker after import.

Firebase Auth does not receive the old PHP password hashes in this migration. Customers will need to use Firebase's password reset flow before signing in again. Existing admin roles are imported as server-side Firebase custom claims.

## Administrator

Register the administrator account through the site, then grant the `admin` custom claim with Firebase Admin credentials:

```powershell
npm --prefix functions run set-admin -- admin@example.com
```

The account must already exist in Firebase Authentication. Sign out and back in after its claim is set. Never grant the admin claim from browser code.

## Store operations

- The Customers section can suspend and reactivate customer accounts without deleting their profiles or order history.
- Verify GCash payments in PayMongo before marking an order Paid. Order fulfillment can be updated separately.
- Reports support an inclusive creation-date range and CSV export. Imported daily-sales CSV files use `date,product_id,quantity,unit_price`, allow up to 1,000 rows/2 MB, and are idempotent.
- Product image uploads accept JPG, PNG, WebP, or GIF up to 5 MB and are stored in Firebase Storage.
- Theme preference and shopping cart remain in browser storage.
