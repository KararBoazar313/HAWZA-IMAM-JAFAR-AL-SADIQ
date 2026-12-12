# Hawza private video-token Worker

This Cloudflare Worker issues short-lived Jitsi JWTs only after it verifies the caller's Neon Auth JWT and checks the caller's current Hawza membership/teaching assignment in Neon.

## Required Worker secrets

- DATABASE_URL: connection string for the dedicated read-only Neon role hawza_video_worker (not the Neon owner).
- JITSI_APP_SECRET: private HS256 key shared with the self-hosted Jitsi JWT configuration.

## Required Worker variables

- NEON_AUTH_BASE_URL: Neon Auth base URL for the Hawza branch, including its /hawza/auth path.
- NEON_AUTH_JWKS_URL: JWKS URL for that Neon Auth service.
- JITSI_DOMAIN: public HTTPS host used by the Jitsi iframe (hostname only, no scheme or path).
- JITSI_APP_ID: the configured Jitsi JWT application ID.
- JITSI_SUBJECT: the main XMPP domain configured on the Jitsi server; for docker-jitsi-meet this is usually XMPP_DOMAIN, which may differ from the public web hostname.
- ALLOWED_ORIGINS: comma-separated exact origins. For this application use https://kararboazar313.github.io, https://localhost, and capacitor://localhost.

## Jitsi server requirements

For this self-hosted HS256 issuer, configure the Jitsi server to require JWT authentication, use the same app ID/secret, accept that issuer and audience, reject empty tokens, and disable anonymous guest access. Enable domain verification and set Jitsi's main XMPP domain to the exact JITSI_SUBJECT value used by the Worker.

The token includes a literal lesson-specific room, a five-minute expiry, and a moderator claim only for an assigned teacher or Hawza administrator. Keep the signing secret only in Cloudflare and Jitsi server secret storage. Do not copy it into the app or GitHub.

## Authorization

- Neon Auth JWT signature and expiry are checked against the configured JWKS URL.
- The JWT subject is matched to an active Hawza profile.
- Students need an active class membership and the lesson must be live.
- Teachers need to own the lesson or have a teacher assignment for its class.
- Only a teacher authorized for that class, owner or admin can start a planned/live lesson.
- Join tokens must match the exact room URL already stored for the live lesson.
- Room names are restricted to a generated per-lesson identifier; wildcard room claims are never issued.

## Build and deploy

Run npm install and npm run build, then npx wrangler deploy from this directory. The supplied wrangler.toml targets dist/index.js.

This service is not operational until a private JWT-enabled Jitsi server and the Worker variables/secrets above are provisioned.
