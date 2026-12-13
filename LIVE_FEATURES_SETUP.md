# Live feature integration status

All work described here is staged on the development branch `feature/complete-live-resources`. It is not merged into `main`, and the Android APK workflow has not been run during this development phase.

## Code and database now prepared

- `hawza-live-classroom.js`: private Jitsi room flow. It checks the configured host, generates a unique room name, and passes that exact room name to the server-side token issuer before setting the lesson live. The server and domain are not yet provisioned.
- `hawza-audio-recorder.js`: microphone recording and attaching a lesson audio file, subject to the existing 4 MB lesson attachment limit. This records lesson audio; it is not itself a live call.
- `hawza-notifications.js`: in-app notification bell, unread counter, toast and refresh while the app is open.
- `hawza-push.js`: Capacitor native push registration, user permission request, FCM token registration with Neon, foreground handling, tap navigation and token removal during logout. The enable button mounts inside the existing notification panel. The app packages the Capacitor push plugins locally during the web-asset build; it no longer downloads native plugin modules at runtime.
- `workers/hawza-push/`: Cloudflare Worker source that reads the private delivery outbox, calls Firebase FCM HTTP v1, records success per device, retries temporary errors, and disables tokens FCM reports as unregistered.
- `scripts/copy-web.mjs`: copies the feature JavaScript files into Capacitor's `www` folder, so the Android package actually includes them.
- Android workflow: includes CAMERA, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS and POST_NOTIFICATIONS permissions; it validates the optional Firebase Android config Actions secret against the package ID. The Capacitor Firebase guide requires the Android `google-services.json` in `android/app/`; this project receives it from the protected GitHub Actions secret at build time.

Neon now contains:
- `device_tokens`: device token storage scoped to the signed-in profile.
- `push_outbox`: one server-side queue record per application notification.
- `push_deliveries`: per-device delivery state, to prevent successful devices from receiving duplicates on retries.
- Secure `register_my_device_token` and `unregister_my_device_token` RPCs. The profile ID is derived from the signed-in session; the app cannot choose another user's ID.
- A trigger that copies new in-app notifications to the push outbox.
- A dedicated `hawza_push_worker` database login with restricted table and column grants and RLS policies. The Worker must not use the Neon owner password.

The existing database notification triggers produce in-app notifications for class messages; lesson publication/start/end; homework and exam publication; schedule changes; student-report submission/review; and homework/exam submission and grading.

## What is not live yet

Push delivery while the app is closed is not active until Firebase and the Worker are configured and deployed. The database queue and code are ready, but no real phone token has been tested.

1. Create a Firebase project and register an Android app with package ID `com.kararboazar313.hawza.jafarsadiq`.
2. Download its `google-services.json`. On Windows PowerShell, with the file in Downloads, copy its Base64 content to the clipboard:
   ```powershell
   $path = Join-Path $HOME 'Downloads/google-services.json'
   [Convert]::ToBase64String([IO.File]::ReadAllBytes($path)) | Set-Clipboard
   ```
   In GitHub, open the repository **Settings → Secrets and variables → Actions → New repository secret**. Set the name to `GOOGLE_SERVICES_JSON_BASE64`, paste the clipboard content as its value, and save. Do not commit the JSON file.
3. Create a Firebase service account with permission to send FCM messages. Add the entire JSON as the Cloudflare Worker secret `FIREBASE_SERVICE_ACCOUNT`; never paste the private key into chat or the repository.
4. Configure the Cloudflare Worker secrets `DATABASE_URL` (the restricted `hawza_push_worker` database connection) and `CRON_SECRET`, build and deploy the Worker, and add a once-per-minute Cron Trigger.

The FCM client plugin versions are pinned to Capacitor 7's compatible major version and bundled into the Capacitor web directory. Android 13 and later also require the user to grant notification permission at runtime; the app asks through its explicit enable-notifications control. FCM background notification delivery still requires a valid Firebase Android config, a registered device token, the deployed push Worker, and its Firebase service-account secret. Android will route notification payloads to its system tray when the app is backgrounded; force-stopping the app can require reopening it before messages resume.

## Video and audio call

The Jitsi user interface and room/JWT matching logic are staged. The video-token Worker validates Neon Auth against the branch JWKS, checks class membership/teacher assignment, and issues five-minute room-bound JWTs. Its Jitsi subject claim is bound to the exact public hostname used in the meeting URL; wildcard room claims are not issued.

Actual calling still needs a privately administered Jitsi server with JWT authentication and working WebRTC media networking, plus the Worker variables/secrets and the app's public Worker/domain settings. Jitsi's `token_affiliation` role module must be active so only assigned teachers/admins become moderators; automatic first-participant ownership must be disabled and teacher/student roles tested separately. The signing key must stay on the server/Worker. No public anonymous meeting room is used for production.

The lesson audio recorder is available as a separate feature; in-call microphone and camera functionality will work only after the actual meeting service is connected and tested on Android hardware.

## Build policy

Do not merge this feature branch into `main` or run the Android APK workflow until Firebase configuration, the push Worker deployment, the private meeting service, and a code review are complete. The user asked to build the APK once after the requested functions are finished, not after each code change.


## External meeting provider fallback (December 2026)

The lesson model already stores `meeting_url`. The classroom UI accepts a teacher/admin-provided HTTPS meeting link and displays an explicit **Open meeting on external platform** action. This is a link handoff only: it opens the provider in the browser/app; it is not an embedded in-app conference and does not imply API integration.

Research status:
- Gharar (`gharar.ir`): public search found its meeting landing page and share-link patterns, but no official public developer API/SDK/iframe documentation or verifiable current permanent-free terms. Do not claim in-app embedding, open-source status, or guaranteed free use without confirmation from Gharar support.
- iRoom: has official developer API docs for room creation, members, reports and artifacts, but its API requires a paid licence. It is not a zero-cost option for this Hawza requirement. See https://iroom.live/docs/developer-api/guide and https://iroom.live/pricing.
- Jitsi: its official External API supports embedding Jitsi into an app, but Jitsi explicitly says the public `meet.jit.si` service is for testing integrations and is not intended for production apps. Use a self-hosted deployment for production. See https://jitsi.org/api/.
- HiData's Iran VPS offer is a 24-hour trial only; it is not a permanent free server. See https://hidata.org/en/vps/free/.

Do not switch the production provider or populate `hawza-video-config.js` until the provider's current cost, integration permission, access from Iranian ISPs without VPN, and 40-participant audio/video behavior are confirmed.

The current external-link path is deliberately a temporary fallback. Production-grade in-app conferencing still requires a supported API/SDK or a Jitsi deployment with a continuously available server and network capacity.
