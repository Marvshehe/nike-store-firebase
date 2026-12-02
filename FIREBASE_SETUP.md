# Firebase setup

The application uses Firebase Authentication and Cloud Firestore. Checkout submits Cash-on-Delivery order requests directly to Firestore, so it works on the Spark plan without a payment processor or Cloud Function. Requests are not confirmed orders: review stock, final price, and delivery details manually in the Firestore `orderRequests` collection before accepting them. MySQL is no longer used by the app. `database/laragon.sql` remains the source schema for the optional one-time migration.

## Project setup

The Firebase project `nike-store-marvshehe-2026` is on the no-cost Spark plan. Its Standard Cloud Firestore database is in `asia-southeast1` (Singapore), production rules are published, Email/Password sign-in is enabled, and the `Nike Store Web` app is registered. Its public web configuration is already in `js/firebase-config.js`. Do not put service-account keys or payment/email secrets in that file.

1. Install dependencies with `npm install` and `npm --prefix functions install`.
2. Run `npx firebase login`, then start local emulators with `npm run dev`. The app opens at `http://127.0.0.1:5000`; local Auth, Firestore, Functions, and Storage are isolated from production.
3. Cloud Storage for Firebase and Cloud Functions require the Blaze pay-as-you-go plan. Billing has not been enabled, so the production Storage bucket and Functions API are not deployed. Product image uploads and protected admin operations remain unavailable until those services are configured and deployed.
4. Do not upgrade to Blaze unless you have reviewed the pricing and accepted possible charges. If you later deploy Functions for admin operations, set the Resend secret below first.

The optional Functions API requires Firebase ID tokens and enforces administrator custom claims. Firestore rules deny direct writes to products and confirmed orders; they only allow active customers to create their own pending COD request. No payment is collected at request time. Resend credentials are only used by the optional Functions API:

```powershell
npx firebase functions:secrets:set RESEND_API_KEY
```

Set `RESEND_SENDER_EMAIL` and `RESEND_SENDER_NAME` in a local `functions/.env.nike-store-marvshehe-2026` file. Use a verified Resend sender. Do not commit any secret values.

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
- Review COD requests in Firestore and contact the customer to confirm availability, final price, and delivery before accepting an order.
- Reports support an inclusive creation-date range and CSV export. Imported daily-sales CSV files use `date,product_id,quantity,unit_price`, allow up to 1,000 rows/2 MB, and are idempotent.
- Product image uploads accept JPG, PNG, WebP, or GIF up to 5 MB and are stored in Firebase Storage.
- Theme preference and shopping cart remain in browser storage.
