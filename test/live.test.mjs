// Optional live check against the real API. Never signs a payment.
// Run with: MIRAI_LIVE=1 npm run test:live
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const live = process.env.MIRAI_LIVE === "1";
const base = process.env.MIRAI_API_URL || "https://api.mymirai.online";

test("live API health and 402 terms", { skip: !live }, async () => {
  const h = await (await fetch(base + "/health")).json();
  assert.equal(h.status, "ok");
  const r = await fetch(base + "/v1/hash/compute", { method: "POST" });
  assert.equal(r.status, 402);
  const pr = JSON.parse(Buffer.from(r.headers.get("payment-required"), "base64").toString());
  assert.equal(pr.accepts[0].network, "eip155:8453");
  assert.equal(pr.accepts[0].payTo.toLowerCase(), "0x9042807ad44963749331d9bf15ef73c4c23a1f62");
});

test("live tool call without a wallet", { skip: !live }, async () => {
  const c = new Client({ name: "live", version: "1.0.0" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env: { PATH: process.env.PATH, MIRAI_API_URL: base }, stderr: "ignore" }));
  try {
    const r = await c.callTool({ name: "hash_compute", arguments: { text: "abc" } });
    const t = r.content.map((x) => x.text).join("\n");
    assert.ok(r.isError ? /HTTP 402/.test(t) : /one free call/.test(t), t);
  } finally { await c.close(); }
});
