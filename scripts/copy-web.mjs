import { mkdir, copyFile } from "node:fs/promises";
await mkdir("www", { recursive: true });
for (const file of ["index.html", "manifest.json", "sw.js", "icon.svg", "version.json", "app-build.json"]) {
  await copyFile(file, `www/${file}`);
}
console.log("Web assets copied to www/");
