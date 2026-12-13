import { build } from "esbuild";

await build({
  entryPoints: ["hawza-push.js"],
  outfile: "www/hawza-push.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  sourcemap: false,
  legalComments: "none"
});

console.log("Native push plugin bundle created in www/hawza-push.js");
