# Hawza private video-token Worker

This Cloudflare Worker issues short-lived Jitsi JWTs only after it verifies the caller's Neon Auth JWT and checks the caller's current Hawza membership/teaching assignment in Neon.

## Required Worker secrets

- `DATABASE_URL`: connection string for the dedicated read-only Neon role `hawza_video_worker` (not the Neon owner).
- `JITSI_APP_SECRET`: private HS256 key shared with the Jitsi server's JWT configuration.

## Required Worker variables

- `NEON_AUTH_BASE_URL`: the exact Neon Auth branch URL, including its `/hawza/auth` path.
- `NEON_AUTH_JWKS_URL`: the JWKS endpoint for that same Neon Auth branch.
- `JITSI_DOMAIN`: the public HTTPS hostname used in meeting URLs (hostname only, no scheme or path).
- `JITSI_APP_ID`: the application ID configured on the Jitsi Prosody server.
- `ALLOWED_ORIGINS`: comma-separated exact origins. For this application include `https://kararboazar313.github.io`, `https://localhost`, and `capacitor://localhost`.

The Worker sets the Jitsi JWT `sub` claim to the lowercase `JITSI_DOMAIN`, because this application uses single-domain `https://HOST/ROOM` meeting URLs. It sets `iss` and `aud` to `JITSI_APP_ID`. These values must match the Jitsi server's token-auth configuration. Do not use wildcard room or subject claims.

## Jitsi server requirements

Use a privately administered Jitsi Meet server with HTTPS and working WebRTC media networking (including the Jitsi Videobridge UDP media port and appropriate NAT/relay configuration). A Cloudflare Worker is only the token issuer; it does not host the audio/video media service.

For Docker Jitsi Meet, configure JWT authentication with the same app ID and secret, enable token verification on the main MUC component, set `JWT_ALLOW_EMPTY=0`, and keep anonymous guest access disabled. Configure the accepted issuer and audience to match the Worker values.

**Role separation is required before production use.** The Worker places `context.user.moderator` in the JWT only for a class-authorized teacher or Hawza administrator. Enable the Jitsi `token_affiliation` Prosody module on the main MUC component (Docker variable `XMPP_MUC_MODULES=token_affiliation`, if supported by the deployed image), and disable automatic first-participant ownership (`ENABLE_AUTO_OWNER=0`). Verify that the exact deployed Jitsi image includes and loads `mod_token_affiliation`. Do not launch production classes until a teacher is confirmed as moderator and a student is confirmed as a regular participant in separate test sessions.

Keep the Jitsi signing secret only in Cloudflare Worker secret storage and Jitsi server secret storage. Never put it in the app, GitHub source, or a chat message.

## Authorization

- Neon Auth JWT signature and expiry are checked against the configured JWKS URL and the Neon Auth issuer.
- The JWT subject is matched to an active Hawza profile.
- Students need an active class membership and the lesson must be live.
- Teachers need to own the lesson or have a teacher assignment for its class and subject.
- Only a teacher authorized for that class, owner, or admin can start a planned/live lesson.
- Join tokens must match the exact room URL already stored for the live lesson.
- Room names are restricted to a generated per-lesson identifier; wildcard room claims are never issued.
- Tokens are short-lived (five minutes) and are issued separately for each authorized participant.

## Build and deploy

Run `npm install` and `npm run build`, then `npx wrangler deploy` from this directory. The supplied `wrangler.toml` targets `dist/index.js`.

This Worker is not operational until the Neon role connection, Worker variables/secrets, and a private JWT-enabled Jitsi server are provisioned. The app's public video settings also need the deployed Worker URL and the exact Jitsi domain.
