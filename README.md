# MK Gaming Supply

MK Gaming Supply manages a single merchant’s digital stock, reseller purchases, customer orders, and payments. The Next.js App Router serves the TypeScript frontend and authenticated API. Supabase provides PostgreSQL, Auth, private Storage, and Realtime notifications. Prices and ledger amounts use integer PHP centavos. The interface displays dates in Asia/Manila.

## Run locally

Use Node.js 22 or 24 and npm.

```sh
npm ci
npm run dev
```

Open **http://localhost:3000**. An empty environment starts a seeded, local PostgreSQL-compatible PGlite workspace. Its totals come from inventory, orders and ledger entries. Development data persists in `.stockpulse-local/`. The sample uses fictional accounts, and the payment gateway, Google OAuth and Supabase Storage require configured services. A production-mode build without database credentials exposes a read-only sample.

To explore the reseller interface with sample purchases, set `STOCKPULSE_SAMPLE_ACCOUNT=reseller` in `.env.local` and restart the development server. Set it to `admin` to return to the sample merchant. This setting applies only to the credential-free development workspace. For disposable test runs set `STOCKPULSE_SAMPLE_VOLATILE=1`.

## Connect Supabase

1. Create a dedicated Supabase project. Copy `.env.example` to `.env.local`. Set the exact application origin, project URL, public anon or publishable key, server-side service role or secret key, and PostgreSQL connection string. Use the project’s transaction pooler for serverless deployments, a trusted database role with access to the MK Gaming Supply tables, and certificate-verified TLS for remote connections.
2. Apply `supabase/migrations/001_core.sql`, `002_supabase.sql`, and `003_reliability.sql` in that order. With the Supabase CLI, run `supabase link --project-ref YOUR_PROJECT_REF` and `supabase db push`. The `.fixture` file belongs to the local sample. The migrations create application tables, constraints, signup automation, RLS, the Realtime publication entry, and the private file bucket.
3. In Authentication, enable email/password signup, email confirmation, a ten-character minimum password, six-digit email OTPs, and TOTP enrollment and verification. Configure SMTP. Use the contents of `supabase/templates/confirmation.html` for the signup confirmation template. Keep the recovery email’s confirmation URL. The supplied `supabase/config.toml` carries the local settings. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)
4. Set the Auth site URL to the application origin. Allow `/auth/callback` and `/auth/callback?reset=1` on that origin. To enable Google sign-in, enable Google in Supabase Auth, configure its client ID and secret, and register the Supabase Auth callback URL displayed by the provider panel with Google. [Supabase Google login](https://supabase.com/docs/guides/auth/social-login/auth-google)
5. Restart Next.js. Register your owner account and confirm its email. The signup trigger assigns every new user the reseller role. The server verifies the Auth user on protected requests. RLS exposes only owner-scoped reads on selected tables. Authenticated clients have no write policies on business tables. [Supabase server-side authentication](https://supabase.com/docs/guides/auth/server-side/creating-a-client)

For a local Supabase stack, install the Supabase CLI and Docker, run `supabase start`, and copy its local database and API credentials into `.env.local`. Use the local mail viewer for signup and reset messages.

### Assign the sole administrator

Look up the verified owner in Supabase Authentication → Users and copy the trusted UUID. Run the included assignment migration once using a migration connection and psql. Set `MIGRATION_DATABASE_URL` in your shell to the private migration connection string.

```powershell
psql --dbname="$env:MIGRATION_DATABASE_URL" --set=ON_ERROR_STOP=1 --set=admin_uuid="YOUR-VERIFIED-USER-UUID" --file=supabase/admin/assign.sql
```

The migration records the assignment in the audit log. A partial unique index permits one administrator. Browser input, OAuth metadata, and registration fields cannot assign roles. Sign in again to open the admin workspace.

## Configure PayMongo QR Ph

1. Enable QR Ph for the owner’s PayMongo merchant account. Begin with `PAYMONGO_MODE=test`, and the merchant’s `sk_test_` secret. `PAYMONGO_MODE` has three values: `test` (test keys, tester accounts and test stock only), `trial` (live keys and real money, still tester accounts and test stock only) and `live` (real resellers). Configure test and live secrets in their respective environments.
2. Register an HTTPS webhook for `/api/webhooks/paymongo` in the same merchant environment. Subscribe to `payment.paid`, `payment.failed`, and `payment.refund.updated`. Put that endpoint’s signing secret in `PAYMONGO_WEBHOOK_SECRET`. PayMongo needs a reachable URL, including during sandbox testing. [PayMongo webhook setup](https://docs.paymongo.com/docs/developer-tools-webhook-setup-management)
3. Mark a reseller as a tester in Resellers → Manage and add test stock. Sign in as that reseller, select Buy Stock, choose QR Ph, and proceed. The server locks available units, snapshots the reseller price, and creates the intent, payment method and attachment. The modal displays the provider’s image for the exact PHP amount. GCash and participating bank apps use this QR Ph flow. [PayMongo QR Ph API](https://docs.paymongo.com/docs/payment-acceptance-qr-ph-api)
4. In `test` mode the site shows PayMongo’s test page instead of the QR image, because QR Ph codes made with test keys are real and move real money. Use that page to complete a test transaction. If a webhook never arrives, open workspaces and the daily maintenance job ask PayMongo directly (`sweepPayments`). Verify the signed callback, completed order, receipt, stock transfer and notifications in both accounts. The status refresh reads the server-side order. Webhook processing verifies timestamp, environment, signature, intent, amount, currency and payment status. [PayMongo payment events](https://docs.paymongo.com/docs/developer-tools-webhooks-events)
5. Reservations expire after 30 minutes. Cancellation, failure, and expiration release the reserved units. A paid webhook received after release enters **Payment Review**. Reconcile it against the merchant dashboard and issue the appropriate refund there. Refund events update the local payment record and net revenue. Delivered codes retain their delivery history.
6. After sandbox acceptance, configure a separate live webhook, the matching `sk_live_` key and signing secret, and set `PAYMONGO_MODE=trial`. Pay a small order from the tester account, then switch to `PAYMONGO_MODE=live`.

### Manual merchant payments

In Settings, verify your authenticator, enter the receiving account details, upload an official GCash or bank QR, and enable manual payments. Payment settings changes require recent TOTP verification in a connected workspace. Sign in as a reseller to select the configured channel, scan the merchant QR, and upload a receipt with a unique reference. Orders awaiting verification retain their stock reservation. In Orders, compare the reference and amount with the actual receiving account, then approve or reject. A successful approval delivers the reserved units in one database transaction.

### Customer orders

A reseller purchases inventory, then uses **Customer PO** to select personally owned stock and set the buyer’s price, discount, channel, instructions, and notes. The order reserves the reseller’s units and snapshots their actual acquisition costs. The reseller can copy the buyer message, record payment, complete delivery, and download a receipt. Completing the order records revenue and actual profit. Customer QR images come from that reseller’s settings.

## Google Sheets

Enable the Google Sheets API, configure a Google OAuth consent screen, and create a web OAuth client. Register `APP_ORIGIN/api/sheets/callback` as an authorized redirect URI. Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_TOKEN_KEY`. Generate the encryption key once and store it in your environment’s secret manager.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

In the reseller’s Settings, open **My Google Sheet & account** and continue with Google. The app requests offline access to the spreadsheet it creates, using `drive.file`. Inventory, purchases, customer orders, and finances occupy four dedicated tabs. Spreadsheet writes use literal values. Raw product codes, proof images, account credentials, and payment references stay out of exports to Sheets. Sync Now updates on demand. The maintenance job processes batches of due connections and schedules their next sync. Keep the four generated tab names and place custom calculations in separate tabs. [Google Sheets scopes](https://developers.google.com/workspace/sheets/api/scopes) · [Google OAuth web server flow](https://developers.google.com/identity/protocols/oauth2/web-server)

## Vercel deployment

1. Import the repository into Vercel as a Next.js project. Use the repository root, npm install from the lockfile, and `npm run build`.
2. Configure environment variables for the target environment before building. Public Supabase values are included in the browser bundle at build time. Keep database credentials, service role keys, merchant secrets, Google secrets and the cron secret server-side.
3. Apply the database migrations, assign the trusted administrator, and configure Auth redirects and payment webhooks for the deployed domain.
4. Set a high-entropy `CRON_SECRET`. The supplied `vercel.json` calls `GET /api/maintenance` every minute. It expires reservations, prunes rate-limit counters, and synchronizes due sheets. Use a Vercel plan supporting that cadence, or configure an equivalent external scheduler with an `Authorization: Bearer <CRON_SECRET>` header and remove the Vercel cron entry. [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)
5. Verify registration, OTP, recovery, both Google callbacks, authenticated Realtime notifications, private file upload, sandbox payment delivery, manual review, and scheduled maintenance against the deployed services before accepting live payments.

## Verification

```sh
npm test
npm run typecheck
npm run build
```

The automated database tests exercise price calculation, duplicate reservations, invalid payment amounts, signed webhook replay, inventory delivery, expiration, late payment review, manual reference uniqueness, suspension, duplicate codes, and customer fulfillment.

For the native PostgreSQL integration test, create a dedicated **empty disposable PostgreSQL cluster**. Set `STOCKPULSE_TEST_DATABASE_URL` to its connection string and run `npm run test:postgres`. The test provisions local Auth and Storage interfaces and PostgreSQL roles, applies all migrations, checks RLS and single-admin enforcement, and makes concurrent purchases over independent connections. The cluster can be discarded after the run.

## Inventory CSV

Export the inventory table to obtain the import headers. Prices in the CSV use pesos. The `id` column updates an existing product and an empty ID creates a product. `qty` means units to add. An export sets it to zero so a metadata round trip preserves stock counts. Put codes on separate lines inside a quoted `raw` field, or leave the field empty for quantity-based products. Duplicate codes reject the whole batch. Table exports exclude digital codes.

## Source layout

| Path | Purpose |
| --- | --- |
| `app/` | App Router pages, provider callbacks, authenticated endpoints, and styling |
| `components/` | Admin and reseller views, forms, charts, and shadcn-style UI primitives |
| `lib/commerce.ts` | Transactional inventory, purchase and customer order operations |
| `lib/actions.ts` | Validated server operations and access checks |
| `lib/paymongo.ts` | Merchant QR creation, webhook authentication, settlement and refunds |
| `lib/sheets.ts` | OAuth token storage and private spreadsheet synchronization |
| `supabase/` | Schema, RLS, Auth configuration, private Storage, and administrator migration |
| `tests/` | Inventory, payment and PostgreSQL integration tests |

