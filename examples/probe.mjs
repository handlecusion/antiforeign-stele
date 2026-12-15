import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createGuard } from "antiforeign-stele";
import { prometheusContentType, renderPrometheus } from "antiforeign-stele/metrics";

// Let a browser identify itself without treating its name as an automated action.
const guard = createGuard({
  policyId: "local-probe",
  mode: process.argv.includes("--shadow") ? "shadow" : "enforce",
  blockOn: ["agent", "automation"],
});
const assets = new Map([
  ["/", new URL("./probe.html", import.meta.url)],
  ["/browser.js", new URL("../dist/browser.js", import.meta.url)],
  ["/signals.js", new URL("../dist/signals.js", import.meta.url)],
]);

const server = createServer((req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET" && req.url === "/metrics") {
    res.setHeader("Content-Type", prometheusContentType);
    return res.end(renderPrometheus(guard.stats()));
  }
  if (req.method === "POST" && req.url === "/check") {
    const result = guard.check(req);
    const code = randomUUID().slice(0, 8);
    console.log(code, result.action, result.activity, result.signals.join(","));
    res.writeHead(result.status ?? 200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ code, ...result }));
  }
  const file = assets.get(req.url);
  if (!file || req.method !== "GET") return res.writeHead(404).end();
  res.setHeader("Content-Type", req.url === "/" ? "text/html; charset=utf-8" : "text/javascript");
  res.end(readFileSync(file));
});

server.listen(0, "127.0.0.1", () => {
  console.log("http://127.0.0.1:" + server.address().port + "/");
});
