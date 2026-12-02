# Firebase setup

The application uses Firebase Authentication and Cloud Firestore. Checkout places Cash-on-Delivery orders through a Cloudflare Worker, which verifies the customer, recalculates the total from Firestore products, saves the order, then emails a receipt through Resend. PayMongo is not used. MySQL is no longer used by the app. `database/laragon.sql` remains the source schema for the optional one-time migration.

## Project setup

The Firebase project `nike-store-marvshehe-2026` is on the no-cost Spark plan. Its Standard Cloud Firestore database is in `asia-southeast1` (Singapore), production rules are published, Email/Password sign-in is enabled, and the `Nike Store Web` app is registered. Its public web configuration is already in `js/firebase-config.js`. Do not put service-account keys or payment/email secrets in that file.

1. Install dependencies with `npm install` and `npm --prefix functions install`.
2. Run `npx firebase login`, then start local emulators with `npm run dev`. The app opens at `http://127.0.0.1:5000`; local Auth, Firestore, Functions, and Storage are isolated from production.
3. Checkout is designed to run on [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/limits/) (currently up to 100,000 Worker requests per day). Free-plan limits and Resend email limits apply and can change. Do not upgrade a provider plan unless you have reviewed its [pricing](https://developers.cloudflare.com/workers/platform/pricing/).
4. Create a Cloudflare account, open PowerShell in `workers/checkout`, sign in with `npx wrangler login`, and deploy with `npx wrangler deploy`. This creates the Worker and prints its `workers.dev` URL.
5. In Google Cloud Console, open project `nike-store-marvshehe-2026`. Under **IAM & Admin > Roles**, create a custom role with `datastore.entities.get` and `datastore.entities.create`. Under **IAM & Admin > Service Accounts**, create a service account, grant it only that role, and create a JSON key. From `workers/checkout`, set the key with `npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON`.
6. Set the Resend API key with `npx wrangler secret put RESEND_API_KEY`. Enter each secret directly into the Wrangler prompt; never send it in chat or commit it. The Worker variables already contain the Firebase project settings; replace the `orders@example.com` sender in `workers/checkout/wrangler.toml` with an address verified by Resend, then run `npx wrangler deploy` again.
7. Set `checkoutConfig.apiUrl` in `js/firebase-config.js` to the Worker URL from step 4, then deploy Firebase Hosting. If testing locally, keep Worker secrets in an ignored `workers/checkout/.dev.vars` file.

The Worker verifies Firebase ID tokens and active customer profiles, ignores browser-supplied prices, reads current prices and stock status from Firestore, saves confirmed COD orders in the `orders` collection, and attempts to send the receipt. If email delivery fails, the order is still saved and checkout tells the customer to contact the store. A verified Resend sender and valid API key are required for receipts.

Firebase Cloud Functions remain undeployed on Spark. Product image uploads and the Firebase admin API still require Firebase Blaze; checkout does not use those Functions.

## Data migration

`database/laragon.sql` creates the MySQL schema and seeds ten products. If the existing MySQL database is reachable, migrate its products, users, orders, and daily-sales data after Firebase is configured:

No records from the existing MySQL instance have been imported; it was unavailable during setup. The ten seeded products in the SQL file remain there until the migration is run.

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
- Review confirmed COD orders in the Firestore `orders` collection. Payment status starts as pending because payment is due on delivery.
- Reports support an inclusive creation-date range and CSV export. Imported daily-sales CSV files use `date,product_id,quantity,unit_price`, allow up to 1,000 rows/2 MB, and are idempotent.
- Product image uploads accept JPG, PNG, WebP, or GIF up to 5 MB and are stored in Firebase Storage.
- Theme preference and shopping cart remain in browser storage.
