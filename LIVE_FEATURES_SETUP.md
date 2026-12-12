# Live classroom configuration

The app's video-call UI intentionally requires a private meeting domain and a server-issued, short-lived JWT before embedding Jitsi. Do not use open public meeting rooms for student classes. Set `window.HAWZA_VIDEO_DOMAIN` and implement `window.HAWZA_GET_MEETING_TOKEN(lessonId)` through a trusted server endpoint before enabling embedded calls.

Audio capture and the top-bar in-app notification center are implemented in `hawza-live-features.js`. Database triggers generate recipient notifications for class messages, lessons, homework, exams, schedules, report submission/review, assignment submissions, and grading. Notifications are refreshed while the app is open; true background push still needs a push provider and subscription endpoint.
