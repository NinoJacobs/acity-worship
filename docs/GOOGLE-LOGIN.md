# Enable Acity’s Google sign-in

Email/password login is enabled. Google is deliberately disabled until Acity owns its OAuth credentials; Neon's shared development Google client is not configured for church members.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select the Acity project. Set up the Google Auth Platform consent screen with **Acity Worship**, a support email and developer contact.
2. Create an OAuth client with application type **Web application**.
3. Set the authorized JavaScript origin to:

   ```text
   https://ninojacobs.github.io
   ```

4. Set the authorized redirect URI **exactly** to:

   ```text
   https://ep-soft-poetry-bhz0vch2.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth/callback/google
   ```

   This is the Neon authentication callback, not the GitHub Pages homepage.
5. Open [Neon Console](https://console.neon.tech/), select project **acity-worship** (`broad-tooth-28117009`), branch **main**, then **Auth → Configuration → OAuth providers**. Add **Google** with the Client ID and Client Secret. Enter the secret directly in Neon, not in GitHub, chat, frontend code or `dist/config.js`.
6. If Google consent is still in Testing mode, add the accounts allowed to test it. Before general church access, publish the consent app and complete any verification Google requests.
7. Confirm the provider is configured, then enable the Google button and deploy the frontend:

   ```sh
   neon link --project-id broad-tooth-28117009 --branch main -y
   ACITY_GOOGLE_ENABLED=true node --env-file=.env.local scripts/configure-frontend.mjs
   git add dist/config.js
   git commit -m "Enable Acity Google sign-in"
   git push github main
   ```

   Alternatively, tell Codex once the credentials are configured and it can verify the provider and enable the button.
8. Test Google sign-in, return to `https://ninojacobs.github.io/acity-worship/`, reload, and sign out. Verified `ninojacobs1@gmail.com` is the designated church administrator regardless of sign-in provider.

The SDK owns the OAuth flow. The app never receives or stores the Google client secret. New Google users still request Acity membership and need administrator approval.

References: [Neon OAuth setup](https://neon.com/docs/auth/guides/setup-oauth), [Google OAuth web application flow](https://developers.google.com/identity/protocols/oauth2/web-server).
