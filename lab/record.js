import { createHash } from "node:crypto";
import { createGuard } from "../dist/server.js";
import { version } from "../dist/version.js";

const guard = createGuard({ blockOn: [] });
const counters = [
  "mouse", "zeroPressure", "center", "shortPress", "touch", "synthetic",
  "input", "insertText", "composing", "paste", "keyDown", "other",
];

// Only the two test links can write. No request headers, form data, or free
// text are copied to logs. Results are read through the project owner's CLI.
export default function record(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).end();
  const token = req.headers["x-trial"];
  if (typeof token !== "string" || !/^[a-f0-9]{32}$/.test(token)) return res.status(404).end();
  const digest = createHash("sha256").update(token).digest("hex");
  const index = process.env.TRIAL_DIGESTS?.split(",").indexOf(digest);
  const trial = ["control", "pickle"][index];
  if (!trial || !(Date.now() < Number(process.env.TRIAL_END))) return res.status(404).end();
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")
      || Number(req.headers["content-length"]) > 1024) return res.status(400).end();
  const payload = req.body;
  if (!payload || !["open", "submit"].includes(payload.stage)
      || typeof payload.run !== "string" || !/^[a-f0-9]{8}$/.test(payload.run)
      || !Number.isInteger(payload.seconds) || payload.seconds < 0 || payload.seconds > 900) {
    return res.status(400).end();
  }
  const counts = {};
  for (const name of counters) {
    const n = payload.counts?.[name];
    if (!Number.isInteger(n) || n < 0 || n > 99) return res.status(400).end();
    counts[name] = n;
  }
  // A tab opened before the update may still submit the original counters.
  if (payload.version !== undefined) {
    const n = payload.counts.distinctCenters;
    if (payload.version !== version || !Number.isInteger(n) || n < 0 || n > Math.min(3, counts.center)) {
      return res.status(400).end();
    }
    counts.distinctCenters = n;
  }
  const { signals, agent, action } = guard.check(req);
  const result = {
    version: payload.version === version ? version : "0.2.0",
    trial, run: payload.run, stage: payload.stage, at: new Date().toISOString(),
    seconds: payload.seconds, signals, agent, action, counts,
  };
  console.log("STELE_V1 " + JSON.stringify(result));
  res.status(200).json({ run: result.run, action, signals });
}
