# Live feature integration status

The following code is staged on the development branch `feature/complete-live-resources`; it is not merged into `main` yet, so no APK build is triggered during development:

- `hawza-live-classroom.js`: secure video-room interface, external HTTPS meeting-link support, and Jitsi IFrame integration.
- `hawza-audio-recorder.js`: in-app microphone recording and attaching the audio to a lesson.
- `hawza-notifications.js`: top-bar notification bell, unread counter, alert toast, and message-page refresh.
- `sw.js`: offline cache includes all three feature files.
- Android workflow: includes CAMERA, RECORD_AUDIO, and MODIFY_AUDIO_SETTINGS permissions.

The database now creates recipient-scoped notifications for class messages; lesson publication/start/end; homework and exam publication; schedule changes; student-report submission/review; and homework/exam submission and grading.

## Remaining service configuration

Embedded video meetings are deliberately disabled until the institution has a private Jitsi/JaaS domain and a trusted server endpoint that issues short-lived JWTs after checking the signed-in user's access to the requested lesson. The browser must never contain the signing secret. The public meet.jit.si service is for testing integrations, not production apps.

Teacher-provided HTTPS meeting links can still be opened externally. True background push notifications (when the app is closed) also need a push provider and a server-side subscription endpoint. The in-app bell/toasts poll while the app is open.

## Build policy

Do not merge the feature branch into `main` or run the Android workflow until the remaining service configuration and code review are complete.
