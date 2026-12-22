# Acity Worship

A worship and creative team planner exclusively for Acity Church.

**Site:** https://ninojacobs.github.io/acity-worship/

The public GitHub Pages frontend now uses a real hosted backend. Church records are no longer stored in browser local storage. The old demo-switching controls are removed; no sample people or rosters are imported into production.

## Accounts and church membership

1. Choose **Create an account** and enter your own email and password.
2. Verify your email with the code delivered by Neon Auth.
3. Set up your profile, choose your instruments/vocals/production roles, and request to join Acity.
4. The church administrator approves new members before they can be scheduled or read the team directory.

The verified account **ninojacobs1@gmail.com** is the protected **super admin** and automatically has Acity membership. Existing accounts are upgraded automatically on their next authenticated workspace request. It must be created by its owner with their own password. The application never grants administrator rights based on a browser-supplied email or role.

Email sign-in, verification-code entry, code resend, password reset and sign-out are implemented. Email currently uses Neon's managed shared sender. Configure church-owned custom SMTP in Neon Auth before a full production rollout, as required by Neon's production checklist. No application mailer credentials were invented or added. Roster publishing creates requests inside the app; it does not send roster-notification emails.

**Google sign-in remains disabled pending Acity-owned OAuth credentials.** Exact callback URL and setup steps are in [docs/GOOGLE-LOGIN.md](docs/GOOGLE-LOGIN.md). It does not use OpenAI login.

## Infrastructure

- Frontend: GitHub Pages; GitHub Actions installs dependencies, rebuilds the auth SDK, runs checks and planner/security tests, then deploys `dist/`.
- Backend: Neon Function **acityapi**, Node.js 24, Frankfurt (`aws-eu-central-1`).
- Database: Neon Postgres, project **acity-worship** (`broad-tooth-28117009`), production branch **main** (`br-broad-fire-bhn2rfhk`).
- Identity: Neon Managed Better Auth, verified email/password, branch-specific users and sessions.
- API: `https://br-broad-fire-bhn2rfhk-acityapi.compute.c-10.eu-central-1.aws.neon.tech`
- Auth: `https://ep-soft-poetry-bhz0vch2.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth`
- Development/test branch: **backend-setup** (`br-icy-sky-bhl9kugv`), isolated from production accounts and records.

Uses the existing Neon account's free plan; no paid upgrade or separate always-on machine was configured. Compute scales down when idle. The original private ChatGPT Sites demo is a separate, older deployment; GitHub Pages is the current application.

## Permissions, privacy and persistence

The API verifies the signed JWT's signature, issuer and expiration, then reads the current identity and email-verification/ban state from Managed Auth. Unauthenticated and unverified callers cannot read or modify the workspace. A signed-out browser clears the current app view; already-issued JWTs remain valid until their short expiration, as with Managed Auth generally.

- Every write is a named command validated on the server; arbitrary workspace uploads are not accepted.
- Members edit only their own profile, availability and assignment responses.
- Only approved **admins or the super admin** can approve members or create, assign, plan, reopen and publish services. Only the protected super admin can grant or revoke admin access for approved members, using **Make admin / Remove admin** in People & teams or a member profile. The super-admin role cannot be removed or assigned to another account through the app. Revocation is enforced on the next API request, even with an existing login token.
- Unapproved users receive only their own profile and service-date metadata. Approved members receive the directory and published rosters without other members' email addresses or availability. Admins can inspect those fields for planning.
- One transactional JSONB workspace row holds Acity records; writes use a row lock and revision comparison. A stale write returns **409** and the UI refreshes for review rather than replaying or overwriting changes.
- Authenticated requests are limited to 120 per user per minute using a shared database counter. CORS permits the GitHub Pages origin and the documented local preview origins. CORS is not treated as authentication.
- Parameters use SQL bindings; request bodies are limited to 256 KiB. Database credentials and provider secrets never enter the frontend or repository.

The planner fills as many roles as possible using approved members with matching skills. Unanswered dates count as available. Explicit Unavailable and Not sure choices exclude a member from planning for that date. Availability never confirms an assignment. It favours lighter workloads/preferred roles, preserves kept assignments, and prevents multiple same-day assignments. Publication requires a complete, conflict-free roster. Changing availability away from Available declines published assignments on that date.

## Notifications

Existing upcoming rosters and pending requests can be added once with `node --env-file=.env.local scripts/backfill-notifications.mjs`; it is safe to repeat. The bell holds each user's latest 50 notifications from the last 90 days. Read status is saved server-side across devices. Notifications include new/changed/removed roster assignments, membership requests and decisions, administrator access changes, confirmed/declined assignments, published rosters for other admins, and open roles after auto-planning. Admin-only items become inaccessible when access is revoked.

Click the bell, then **Enable browser alerts** to opt in on a supported browser. Browsers/OS settings control delivery. On iPhone/iPad, install the site to the Home Screen and launch it there. If Web Push registration is blocked but notification permission is granted, the app clearly offers alerts while Acity is open. That opt-in preference is the only notification setting stored locally; it is cleared on sign-out. The inbox works even when browser alerts are disabled. Browser previews contain no names or email addresses. Click an alert to open the relevant service or team view.

Web Push uses browser-managed push services and server-side VAPID credentials; no paid push provider or Google OAuth client is required. The worker handles push only and never caches account data or API responses. It is scoped to `/acity-worship/` on GitHub Pages. Signing out unsubscribes that browser. Up to eight devices are allowed per user.

Notifications are committed with the church change in Postgres; a failed push does not lose the inbox entry. Delivery uses a durable outbox, at most three attempts within 24 hours, with later requests waking deferred retries. No always-on worker or periodic database job is added. Push send failures keep the inbox intact; three failed attempts do not trigger infinite retries. When the app is visible, its inbox refreshes once a minute; hidden tabs do not poll. This uses the existing Neon quotas.

Before a backend deploy, prepare keys locally and preserve them across deployments:

```sh
node scripts/prepare-push-keys.mjs
node scripts/prepare-praisecharts.mjs
npm run deploy:backend
```

The generated `.env.push-keys` and `.env.local` files are ignored and private. `VAPID_PRIVATE_KEY` lives in the deployed Function environment, never in the frontend. The browser receives the public key only. Expired subscriptions are removed after push-service 404/410 responses. Subscription registration restricts endpoints to recognised browser push hosts to prevent arbitrary server-side requests.

## Local development and backend deployment

Requires Node.js 24+, npm, Python 3 for the static dev server, and an authenticated Neon CLI for backend operations.

```sh
npm ci
neon link --project-id broad-tooth-28117009 --branch backend-setup -y
# If the branch does not have its declared services yet, provision before env pull:
node scripts/prepare-push-keys.mjs
node scripts/prepare-praisecharts.mjs
npm run deploy:backend
neon env pull
npm run migrate
node --env-file=.env.local scripts/configure-frontend.mjs
npm run build:auth
npm run dev
# http://127.0.0.1:5180
```

`.neon` and `.env*` are ignored. `dist/config.js` contains public service URLs only. Confirm it points to **main** before publishing a production frontend. Do not run the staging-account or staging-reset scripts on production; they explicitly reject other branches.

For a production backend update:

```sh
neon checkout main
node scripts/prepare-push-keys.mjs
node scripts/prepare-praisecharts.mjs
npm run deploy:backend
neon env pull
npm run migrate
node --env-file=.env.local scripts/configure-frontend.mjs
# Preserve/enable googleEnabled only after configuring Acity-owned Google credentials.
```

Review `neon config plan` before changing existing infrastructure. Schema creation is idempotent. Backend deployment uses the local authenticated Neon CLI; GitHub Actions handles only the frontend and has no Neon credentials.

## Verification and contract

```sh
npm run check
npm test
postman collection lint 'postman/collections/Acity API'
postman collection run 'postman/collections/Acity API' -i health -i 'anonymous Workspace' -i 'invalid Token'
```

- `tests/notifications.test.js`: notification routing, privacy previews, subscription validation, per-user API boundaries and encrypted Web Push request checks.
- `tests/subscription-api.cjs`: live per-user subscription registration, unsubscribe isolation, concurrent ownership and endpoint-validation checks, with test endpoints cleaned up without sending provider messages.
- `tests/service-worker-check.cjs`: simulated push event through a real registered worker and browser notification API.
- `tests/push-roundtrip.cjs`: real staging publication-to-browser-alert check; uses background Web Push where available and verifies the explicitly labelled foreground fallback otherwise. Background provider delivery remains dependent on browser/OS support.
- `tests/planner.test.js`: 10 planner and persistence invariants.
- `tests/security.test.js`: 17 server authorization, data-projection, validation, CORS, rate-limit and super-admin delegation/revocation checks.
- `tests/backend-browser.cjs`: actual hosted staging Auth/API/Postgres integration in two independent browser sessions: login, profiles, membership approval, service creation, planning, publication, responses, session restoration, sign-out, wrong-password feedback, private-data projection, invalid JWTs, simultaneous-write rejection, super-admin grants/revocations and delegated administrator service/roster management.
- `tests/browser-check.cjs`: signed-out production frontend smoke and mobile layout checks; no fake-user login.
- `postman/specs/acity.openapi.yaml`: the authoritative HTTP contract.
- `postman/collections/Acity API`: reusable requests and anonymous-access assertions, with no saved access tokens.

The staging browser check needs an installed Playwright module and ignored staging-only test credentials:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright node tests/backend-browser.cjs
```

Email delivery to a real inbox and the Google consent flow require owner verification/configuration; automated tests do not claim to prove delivery or production Google sign-in. Neon documentation: [production checklist](https://neon.com/docs/auth/production-checklist), [OAuth configuration](https://neon.com/docs/auth/guides/setup-oauth).


## Sunday planning, replacements and songs

The workspace maintains Sunday services from today's church date through three calendar months ahead, using Africa/Johannesburg time and clamped calendar month ends. It replenishes missing Sundays inside the workspace transaction when a signed-in user loads or changes the workspace; no separate paid scheduler is used. Existing services are kept. Admin deletion suppresses that Sunday so it is not recreated automatically; admins can still create a service manually. Upcoming services are shown by default and past services remain available from **View past services**. The API accepts availability changes within the rolling window and for any scheduled upcoming service, practice or church event beyond it. New dates appear in each member’s availability list on refresh; unanswered dates are available by default without overwriting existing choices. Admins can add roster roles from an event’s roster panel, including events originally created without roles.

A rostered person who becomes unavailable is responsible for arranging an agreed replacement. Declining or changing availability notifies admins and creates a personal reminder; it does not assign responsibility for finding cover to admins. The person contacts an approved teammate with the right role, asks them to mark themselves available, confirms agreement and submits their name from the service. Admins apply that proposal to the published roster; eligibility is rechecked at that point and the replacement receives an assignment notification. Members cannot change other people's assignments.

Approved members can view **Songs**. Admins add, edit and delete songs with a title, artist, key and HTTPS chord/resource link. The rostered **Lead vocals** person (or an admin) selects and orders up to 30 service songs. The resources appear automatically with each selected song. Library edits update saved service resources; deleting a library song preserves its last saved resource in existing service lists. Links open on their external provider; no charts are scraped or uploaded.

**Bulk manage** accepts CSV uploads or pasted CSV, previews the changes and saves the entire batch atomically. Export the library first to get IDs for updates/deletions. Up to 100 changes per batch and 2,000 library songs are supported. The exact columns are `action,id,title,artist,key,resourceUrl`; action is `add`, `update` or `delete`. Leave `id` empty for new songs. For deletion, retain the ID and leave other fields empty. Quoted commas and multiline fields are supported. CSV export escapes spreadsheet formula prefixes.

Additional verification: `tests/planning-updates.test.js` covers rolling dates, deleted-date suppression, bounded availability, permissions, atomic song batches, CSV handling, resource preservation and agreed replacements. `tests/planning-browser.cjs` exercises these flows in real browsers against the isolated staging branch.


## PraiseCharts connection

**Songs → PraiseCharts** provides a per-user OAuth connection, library/catalog search and admin-reviewed song metadata/link import. Production application credentials are stored in macOS Keychain and injected into the backend during deployment; ordinary members use shared song resources without a connection prompt, while admins authorize their own access when importing through the provider API. The private token-encryption key is generated locally and stored in the Neon Function environment; encrypted user tokens stay outside workspace JSON. No provider passwords, purchases or shared account tokens are used. See [the credential-vault deployment and connection guide](docs/PRAISECHARTS.md). Admins can download existing authorized PDF/ZIP charts in a selected available key from the song library or search results. Downloading does not change the saved song key or purchase new resources; files are private, not cached, and limited to 25 MB. Original keys are imported automatically when PraiseCharts supplies them.


Service viewers can now use **Service songs → Download chart** without linking PraiseCharts. The church owner’s authorized account prepares private PDF/ZIP copies for the service in all available keys; downloads check current membership, service visibility and song attachment. Files stay in the existing Neon database (128 MiB total cache cap, 25 MB per file), are deduplicated across services and are removed when no service references them. See the PraiseCharts guide for preparation and verification.

Calendar, birthday sharing, event types, personal subscriptions, Google Calendar setup and song usage reports: [calendar guide](docs/CALENDAR.md).

Privacy centre, personal exports, requests, reviewed erasure, retention controls and restricted audit: [operations guide](docs/PRIVACY-OPERATIONS.md). Church legal/contact details remain TODO; new retention cleanup is disabled. [Incident response draft](docs/INCIDENT-RESPONSE.md).
