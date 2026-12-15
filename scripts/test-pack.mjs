import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const release = process.argv.includes("--release");
const project = JSON.parse(readFileSync("package.json", "utf8"));
const fixture = mkdtempSync(join(tmpdir(), "stele-consumer-"));
try {
  const output = execFileSync("npm", ["pack", "--silent", "--json", "--pack-destination", fixture],
    { encoding: "utf8" });
  const [pack] = JSON.parse(output);
  assert.equal(pack.name, "antiforeign-stele");
  assert.equal(pack.version, project.version);
  assert.equal(pack.filename, pack.name + "-" + pack.version + ".tgz");
  const modules = ["browser", "server", "burst", "signals", "policy", "stats", "metrics"];
  const expected = [
    "README.md", "README.en.md", "CHANGELOG.md", "package.json",
    "assets/cheokhwabi.webp", "examples/probe.mjs", "examples/probe.html", "examples/stele.rules.yml",
    ...modules.flatMap(name => ["dist/" + name + ".js", "dist/" + name + ".d.ts"]),
  ];
  assert.equal(project.license, "MIT");
  expected.push("LICENSE");
  assert.deepEqual(pack.files.map(f => f.path).sort(), expected.sort(), "Unexpected or missing package files");
  assert.ok(pack.files.every(f => f.size > 0));
  const tarball = join(fixture, pack.filename);
  const integrity = "sha512-" + createHash("sha512").update(readFileSync(tarball)).digest("base64");
  assert.equal(integrity, pack.integrity);
  writeFileSync(join(fixture, "package.json"), '{"private":true,"type":"module"}');
  const options = { cwd: fixture, stdio: "inherit" };
  execFileSync("npm", [
    "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "./" + pack.filename,
  ], options);
  const installed = join(fixture, "node_modules", pack.name);
  const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  assert.equal(manifest.version, project.version);
  assert.equal(manifest.license, "MIT");
  assert.deepEqual(readFileSync(join(installed, "LICENSE")), readFileSync("LICENSE"));
  // This project's exports and dev dependencies must be invisible to the consumer.
  cpSync("test", join(fixture, "test"), { recursive: true });
  copyFileSync("scripts/consumer.ts", join(fixture, "consumer.ts"));
  execFileSync(process.execPath, [
    resolve("node_modules/typescript/bin/tsc"), "--strict", "--noEmit", "--target", "ES2022",
    "--module", "NodeNext", "--lib", "ES2022,DOM", "consumer.ts",
  ], options);
  const tests = readdirSync("test").filter(name => name.endsWith(".test.mjs")).sort();
  execFileSync(process.execPath, ["--test", ...tests.map(name => join("test", name))], options);
  if (release) {
    assert.ok(readFileSync("CHANGELOG.md", "utf8").includes("## " + project.version));
    execFileSync("npm", ["publish", "--dry-run", "--ignore-scripts", "--access=public", tarball], options);
    copyFileSync(tarball, pack.filename);
    console.log("Verified", pack.filename, integrity);
  }
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
