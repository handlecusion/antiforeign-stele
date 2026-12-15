import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

// Resolve against either this checkout or the package installed by test:pack.
const entry = createRequire(import.meta.url).resolve("antiforeign-stele");
const probe = join(dirname(entry), "../examples/probe.mjs");

for (const mode of ["shadow", "enforce"]) {
  test("installed probe serves client assets and consistent decisions and metrics in " + mode,
    { timeout: 10_000 }, async t => {
      const args = mode === "shadow" ? [probe, "--shadow"] : [probe];
      const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"] });
      const lines = createInterface({ input: child.stdout });
      t.after(() => { lines.close(); child.kill(); });
      const { value: base } = await lines[Symbol.asyncIterator]().next();
      assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/$/);
      assert.match(await (await fetch(base)).text(), /observeAutomation/);
      for (const asset of ["browser.js", "signals.js"]) {
        const result = await fetch(base + asset);
        assert.equal(result.status, 200);
        assert.match(result.headers.get("content-type"), /javascript/);
        await result.text();
      }

      const headers = { "user-agent": "Aside/1.0 private-detail", "x-stele-sdk": "1" };
      const direct = await fetch(base + "check", {
        method: "POST", headers: { ...headers, "x-stele-direct-input": "1" },
      });
      assert.equal(direct.status, 200);
      const manual = await direct.json();
      assert.equal(manual.activity, "manual-like");
      assert.equal(manual.action, "allow");
      assert.equal(manual.sdk, "current");

      const automated = await fetch(base + "check", {
        method: "POST", headers: { ...headers, "x-stele-automated-click": "1", "x-stele-keyless-fill": "1" },
      });
      assert.equal(automated.status, mode === "shadow" ? 200 : 403);
      const decision = await automated.json();
      assert.equal(decision.mode, mode);
      assert.equal(decision.activity, "likely-automated");
      assert.equal(decision.wouldBlock, true);
      assert.equal(decision.action, mode === "shadow" ? "observe" : "block");
      assert.deepEqual(decision.blockedBy, ["signal:automation"]);
      const metrics = await fetch(base + "metrics");
      assert.equal(metrics.headers.get("cache-control"), "no-store");
      assert.match(metrics.headers.get("content-type"), /^text\/plain; version=0\.0\.4/);
      const body = await metrics.text();
      const labels = '{policy="local-probe",version="1",mode="' + mode + '"} ';
      assert.ok(body.includes("stele_requests_total" + labels + "2\n"));
      assert.ok(body.includes("stele_would_block_total" + labels + "1\n"));
      assert.ok(body.includes("stele_blocked_total" + labels + (mode === "shadow" ? "0" : "1") + "\n"));
      assert.doesNotMatch(body, /private-detail/);
    });
}
