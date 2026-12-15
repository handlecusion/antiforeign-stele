import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Keep tokens, the source repository and the local report out of the upload.
const site = process.argv[2];
if (!site) throw new Error("Provide an empty deployment directory path");
mkdirSync(site, { mode: 0o700 });
for (const dir of ["api", "public", "dist"]) mkdirSync(join(site, dir));
for (const file of ["index.html", "style.css", "client.js"]) copyFileSync("lab/" + file, join(site, "public", file));
for (const file of ["browser.js", "signals.js"]) copyFileSync("dist/" + file, join(site, "public", file));
for (const file of ["server.js", "signals.js", "burst.js", "policy.js", "stats.js"]) {
  copyFileSync("dist/" + file, join(site, "dist", file));
}
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
for (const dir of ["dist", "public"]) {
  writeFileSync(join(site, dir, "version.js"), `export const version = ${JSON.stringify(version)};\n`);
}
copyFileSync("assets/cheokhwabi.webp", join(site, "public/stele.webp"));
copyFileSync("lab/record.js", join(site, "api/record.js"));
copyFileSync("lab/vercel.json", join(site, "vercel.json"));
writeFileSync(join(site, "package.json"), JSON.stringify({ private: true, type: "module" }));
if (process.argv[3] === "--stage-only") process.exit(0);

const tokens = [randomBytes(16).toString("hex"), randomBytes(16).toString("hex")];
const digests = tokens.map(value => createHash("sha256").update(value).digest("hex")).join(",");
const project = "stele-trial-" + randomBytes(5).toString("hex");
const end = Date.now() + 86400000;
mkdirSync(".stele-lab", { mode: 0o700, recursive: true });
writeFileSync(".stele-lab/" + project + ".json", JSON.stringify({ project, tokens, digests, end }),
  { mode: 0o600, flag: "wx" });
console.log(project);
