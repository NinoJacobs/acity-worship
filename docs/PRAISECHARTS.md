# PraiseCharts for Acity

The connection is prepared. **It is not activated:** Acity does not yet have a PraiseCharts API consumer key and secret. Production displays this state explicitly under **Songs → PraiseCharts**. Do not enter your PraiseCharts password into Acity or any environment file.

## Request developer access

Contact **developers@praisecharts.com**, the contact listed in their [API reference](https://developer.praisecharts.com/api). This is a request template to copy and send yourself; no email has been sent:

> Hello PraiseCharts team,
>
> We would like API access for Acity Church's private worship-planning app, Acity Worship. The frontend is hosted at https://ninojacobs.github.io/acity-worship/ and the backend uses Neon Functions and Postgres.
>
> Please advise how to register the application and obtain an OAuth 1.0a consumer key and consumer secret. We plan to let each approved church member authorize their own PraiseCharts account/library, search song metadata, and add public song-resource links to service plans. User access tokens will be stored separately for each user and encrypted on the backend. We do not collect PraiseCharts passwords or share one person's authorization with other members.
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

## Configure the approved credentials privately

The ignored, mode-600 file `.env.praisecharts` is prepared locally. Add only the provider-issued values to these existing fields:

```dotenv
PRAISECHARTS_CONSUMER_KEY=
PRAISECHARTS_CONSUMER_SECRET=
```

Keep the generated `PRAISECHARTS_ENCRYPTION_KEY` in that file unchanged. It is an independent random AES-256 key used to encrypt user authorization tokens. Back it up in your password manager. Losing or rotating it requires affected users to reconnect. Neither it nor the consumer secret belongs in GitHub, frontend configuration, chat, or screenshots.

Then run from the project directory:

```sh
neon checkout main
neon env pull
node scripts/prepare-push-keys.mjs
node scripts/prepare-praisecharts.mjs
npm run migrate
neon deploy --env .env.local
```

The preparation script copies private settings into ignored `.env.local` and derives the correct branch callback. The deployment stores secrets in the Neon Function environment. GitHub Pages continues serving only static files and has no provider credentials. Missing consumer credentials leave the connection disabled; they are not replaced with test values.

## Connect and use

1. Sign in to Acity as an approved member and open **Songs → PraiseCharts**.
2. Select **Connect my PraiseCharts account**. Sign in and choose the library on PraiseCharts' own authorization screen.
3. Return in the same browser and Acity account within ten minutes. Acity exchanges the one-time verifier on the backend.
4. Search your library or the catalog. Admins can choose **Add to Acity**, review the song fields, set a key, and save its public resource link. Members can search and open results but cannot change the shared song library.
5. Disconnect in Acity to delete stored tokens and pending requests. You may also revoke the authorization on PraiseCharts.

This version imports **metadata and public arrangement links**, not purchased PDFs, lyrics, audio or signed download links. Access to purchased resources stays on PraiseCharts. Direct file imports would require a further implementation respecting each person's library authorization and the provider's approved sharing terms; linking one administrator does not grant everyone their purchased content.

## Security and validation

- OAuth 1.0a HMAC-SHA1 signing uses `oauth-1.0a`, as documented by PraiseCharts.
- Request tokens expire locally after ten minutes. Completion requires the verified Acity user, matching token, and a random browser binding kept in session storage. Successful requests are consumed once. Tokens are never accepted for a different user.
- Token payloads in Postgres use AES-256-GCM with account and purpose as authenticated context. Provider secrets and account tokens are never returned to the browser, put in workspace JSON, or included in application logs.
- The public backend callback redirects only to the configured Acity frontend. Transient verifier values travel in a URL fragment, not a frontend query string; the frontend removes the fragment before completing authorization. The callback sets no-store and no-referrer headers.
- Membership is checked for each provider operation. Disconnect remains available even if membership has been removed. Calls are bounded by the existing authenticated rate limit and a 15-second provider timeout.
- No purchases or subscriptions are made by this setup. Any API commercial terms need confirmation from PraiseCharts.

`tests/praisecharts.test.js` checks reference OAuth signatures, signed callbacks, encrypted storage, tampering, user/browser binding, expiry/replay, disabled configuration, permission checks and metadata filtering using simulated provider responses. `tests/praisecharts-storage.mjs` verifies encrypted storage and the one-time authorization lifecycle against the real staging database with a simulated provider. Browser tests cover the pending setup screen and simulated connected flows. **Real PraiseCharts authorization and metadata compatibility remain unverified until credentials are issued.**

References: [API reference](https://developer.praisecharts.com/api), [per-user authorization rules](https://developer.praisecharts.com/guides/authorization/key-concepts), [API usage agreement](https://www.praisecharts.com/company/praisecharts-api-usage-agreement/).
