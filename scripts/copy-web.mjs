import { mkdir, copyFile } from "node:fs/promises";
await mkdir("www", { recursive: true });
for (const file of ["index.html", "manifest.json", "sw.js", "icon.svg", "version.json", "app-build.json", "hawza-live-classroom.js", "hawza-audio-recorder.js", "hawza-notifications.js", "hawza-push.js", "hawza-video-config.js", "hawza-video-client.js"]) {
  await copyFile(file, `www/${file}`);
}
console.log("Web assets copied to www/");
