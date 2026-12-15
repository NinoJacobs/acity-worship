# PraiseCharts for Acity

The production API consumer credentials are configured in **macOS Keychain**, under service `acity-worship/praisecharts/main`, with accounts `consumer-key` and `consumer-secret`. They are injected into the Neon Function's server-only runtime environment when deploying. They are not stored in source, GitHub, frontend files, or `.env` files.

The provider request-token check returned HTTP 200 with a confirmed production callback. This verifies the application credentials, not a person's library access. The same app key and secret serve all of Acity. Ordinary members use the shared song library without a PraiseCharts connection. Only an administrator importing through the API authorizes their own PraiseCharts account. Live catalog and library requests signed with the consumer key/secret alone both returned HTTP 401, confirming that these app credentials do not grant account/library access by themselves.

## Developer registration reference

Contact **developers@praisecharts.com**, the contact listed in their [API reference](https://developer.praisecharts.com/api). This is a request template to copy and send yourself; no email has been sent:

> Hello PraiseCharts team,
>
> We would like API access for Acity Church's private worship-planning app, Acity Worship. The frontend is hosted at https://ninojacobs.github.io/acity-worship/ and the backend uses Neon Functions and Postgres.
>
> Please advise how to register the application and obtain an OAuth 1.0a consumer key and consumer secret. Administrators authorize their own PraiseCharts account/library to search song metadata, add public song-resource links to service plans, and download charts they already have access to in a chosen key. User access tokens will be stored separately for each user and encrypted on the backend. We do not collect PraiseCharts passwords or share one person's authorization with other members.
>
> Production callback URL:
> https://br-broad-fire-bhn2rfhk-acityapi.compute.c-10.eu-central-1.aws.neon.tech/integrations/praisecharts/callback
>
> Please confirm the correct OAuth endpoints, any approval or usage fees, applicable terms for this use, and the supported metadata response fields. Your API reference and older authorization guides show differing hostnames/paths; we have implemented the API reference paths and would like to confirm them before activation.
>
> Thank you.

Optional staging callback (separate app credentials are preferable):

```text
https://br-icy-sky-bhl9kugv-acityapi.compute.c-10.eu-central-1.aws.neon.tech/integrations/praisecharts/callback
```

## Deploy with credentials from the vault

The committed `scripts/praisecharts-keychain.mjs` reads the two production credentials through the macOS Keychain API. Its subprocess output is captured in memory. `scripts/deploy-backend.mjs` passes them only in the deployment process environment; it never puts them in command-line arguments or files.

The ignored `.env.praisecharts` contains the separate token-encryption key only. The environment preparation script refuses a file containing nonempty consumer credentials. Keep `PRAISECHARTS_ENCRYPTION_KEY` unchanged; losing or rotating it requires affected users to reconnect. Back it up in your password manager.

Run from the project directory on this Mac:

```sh
neon checkout main
neon env pull
node scripts/prepare-push-keys.mjs
node scripts/prepare-praisecharts.mjs
npm run migrate
npm run deploy:backend
```

Use **npm run deploy:backend** for production deployments. It loads Keychain credentials into memory and avoids disabling the integration on later updates. A machine without those Keychain entries will fail the production deployment instead of silently removing the credentials. Staging deployments do not receive production consumer credentials.

To verify that the provider accepts the production credentials without linking a person's account:

```sh
node --env-file=.env.local scripts/verify-praisecharts.mjs
```

This prints HTTP status and callback confirmation only; it does not print tokens, keys, or secrets. It creates an unused temporary provider request token, not a purchase or an account grant.

When rotating credentials, update the corresponding entries in **Keychain Access**, then redeploy. Do not add replacement credentials to `.env` files or GitHub. GitHub Actions deploys the static frontend only and has no PraiseCharts credentials.

## Connect and use

1. As an administrator importing songs, sign in to Acity and open **Songs → Set up imports**. Ordinary members use **Songs → View shared resources** with no connection prompt.
2. Select **Authorize PraiseCharts imports**. Sign in and choose the library on PraiseCharts' own authorization screen.
3. Return in the same browser and Acity account within ten minutes. Acity exchanges the one-time verifier on the backend.
4. Search your library or the catalog. Admins can choose **Add to Acity**, review the song fields, keep or change the original key automatically provided by PraiseCharts, and save its public resource link. Search results show the original key for each arrangement. If PraiseCharts does not provide a recognizable key, it is left blank rather than inferred from available transpositions. Ordinary members open saved song resources from the shared library and service song lists, without linking a separate account. They can also browse the public PraiseCharts catalog on its website. They cannot change the shared Acity library.
5. Disconnect in Acity to delete stored tokens and pending requests. You may also revoke the authorization on PraiseCharts.

Song imports save **metadata and public arrangement links**. Admins can also choose **Download chart** in the song library or PraiseCharts search results, select an available key and chart, and download a PDF or ZIP from their authorized PraiseCharts library. The saved song key is not changed. Unpurchased or unavailable charts show an explanation and a link to PraiseCharts; Acity never purchases a resource automatically.

Download requests re-fetch the caller’s current chart entitlements, validate the selected key/file, and sign the provider request on the backend. Only trusted PraiseCharts download URLs for that arrangement are accepted. Account tokens and signed provider requests never reach the browser. Files are checked for PDF/ZIP signatures and a 25 MB limit, then returned as private, noncached attachments. Files are not uploaded into Acity or stored on GitHub Pages. An admin’s authorization is not used to download on behalf of other members.

## Security and validation

- OAuth 1.0a HMAC-SHA1 signing uses `oauth-1.0a`, as documented by PraiseCharts.
- Request tokens expire locally after ten minutes. Completion requires the verified Acity user, matching token, and a random browser binding kept in session storage. Successful requests are consumed once. Tokens are never accepted for a different user.
- Token payloads in Postgres use AES-256-GCM with account and purpose as authenticated context. Provider secrets and account tokens are never returned to the browser, put in workspace JSON, or included in application logs.
- The public backend callback redirects only to the configured Acity frontend. Transient verifier values travel in a URL fragment, not a frontend query string; the frontend removes the fragment before completing authorization. The callback sets no-store and no-referrer headers.
- Membership is checked for each provider operation. Disconnect remains available even if membership has been removed. Calls are bounded by the existing authenticated rate limit and a 15-second provider timeout.
- No purchases or subscriptions are made by this setup. Any API commercial terms need confirmation from PraiseCharts.

`tests/praisecharts.test.js` checks reference OAuth signatures, signed callbacks, encrypted storage, tampering, user/browser binding, expiry/replay, disabled configuration, permission checks and metadata filtering using simulated provider responses. `tests/praisecharts-storage.mjs` verifies encrypted storage and the one-time authorization lifecycle against the real staging database with a simulated provider. Browser tests cover the pending setup screen and simulated connected flows. **The real provider request-token/callback check is verified. An authorized production account has been verified with the account endpoint and both library/catalog searches. Search signing normalizes form-encoded spaces before OAuth signing, and queries request a small metadata projection to avoid oversized arrangement responses. On-demand PDF/ZIP downloading has also been verified against an owned chart in G. Shared file hosting and uploads are not enabled.**

References: [API reference](https://developer.praisecharts.com/api), [per-user authorization rules](https://developer.praisecharts.com/guides/authorization/key-concepts), [API usage agreement](https://www.praisecharts.com/company/praisecharts-api-usage-agreement/).

The browser test covers original-key autofill, changing the saved key, selected-key PDF download with the expected filename, unavailable-chart feedback and mobile layout. Unit tests cover download ownership, rechecking entitlements, trusted download routes, selected-key validation, binary signatures and size limits.


## Service songs: team downloads

Every approved member who can view a published service can choose **Service songs → Download chart**, select an available key and chart, and download it. The viewer does not need a PraiseCharts account or connection. Admins can also download from draft services. The service must still contain that song, and membership/publication are checked on every request.

The church owner's already-authorized PraiseCharts account imports service charts in the background when service songs or their resource links change. Imported PDF/ZIP files are stored privately in the existing Neon database, deduplicated across services by arrangement/key/file. Viewer downloads read those private Acity copies; they never reuse an administrator's provider token to make a viewer's request. The first request can show **Preparing charts** while an import finishes. Pending imports resume on subsequent service-chart requests. No additional paid hosting or always-on scheduler is provisioned.

All provider-available musical keys are imported, within the existing 25 MB per-file limit and a 128 MiB total private chart-storage cap. Files no longer referenced by any service are pruned when the setlists change. Charts in past services remain available while referenced. Nothing is published to GitHub Pages or anonymously accessible. The church remains responsible for the copying permissions of its purchased resources, as with other team chart imports; no purchases are made automatically.

For existing services after deployment, prepare their private charts with:

```sh
node --env-file=.env.local scripts/prepare-service-charts.mjs
```

`tests/service-charts.test.js` covers service/song scoping, publication, approval, revocation, snapshot handling and private API responses. `tests/service-charts-browser.cjs` exercises the real staging database/API and a member browser with synthetic PDF files, including import/storage, selected-key download, no provider account, filenames, unchanged saved key, and draft/anonymous/wrong-song rejection.
