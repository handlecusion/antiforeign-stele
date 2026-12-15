import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

// Fetch only the tagged application records. Never export the platform's raw
// request metadata. Merge overlapping queries so a short retention window is OK.
const [project, scope, mode] = process.argv.slice(2);
if (!/^stele-trial-[0-9a-f]{10}$/.test(project) || !scope) {
  throw new Error("Usage: node lab/collect.mjs <trial project> <Vercel scope> [--follow]");
}
const prefix = ".stele-lab/" + project;
const { end } = JSON.parse(readFileSync(prefix + ".json", "utf8"));
const report = prefix + ".records.json";
const timeout = 10 * 60_000;

function capture() {
  const rows = execFileSync("vercel", [
    "logs", "--project", project, "--scope", scope, "--since", "25m",
    "--query", "STELE_V1", "--json", "--limit", "500",
  ], { encoding: "utf8", timeout: 35_000, maxBuffer: 4_000_000 });
  const records = existsSync(report) ? JSON.parse(readFileSync(report, "utf8")) : [];
  for (const line of rows.trim().split("\n")) {
    if (!line) continue;
    const row = JSON.parse(line);
    if (row.type !== "log" || row.data.requestPath !== "/api/record") continue;
    const message = row.data.message;
    if (!message?.startsWith("STELE_V1 ")) continue;
    const entry = JSON.parse(message.slice("STELE_V1 ".length));
    if (!records.some(r => r.at === entry.at && r.run === entry.run && r.stage === entry.stage)) {
      records.push(entry);
    }
  }
  records.sort((a, b) => a.at.localeCompare(b.at));
  const temp = report + "." + process.pid;
  writeFileSync(temp, JSON.stringify(records, null, 2) + "\n", { mode: 0o600 });
  renameSync(temp, report);
  console.log(JSON.stringify({ at: new Date().toISOString(), records: records.length,
    submissions: records.filter(r => r.stage === "submit").map(r => [r.trial, r.run, r.signals]) }));
}

do {
  try {
    capture();
  } catch (error) {
    if (mode !== "--follow") throw error;
    console.error(new Date().toISOString(), "Collection failed, retrying on next interval.");
  }
  if (mode !== "--follow" || Date.now() >= end) break;
  await delay(Math.min(timeout, end - Date.now() + 20_000));
} while (true);
