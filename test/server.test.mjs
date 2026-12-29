import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { GUIDES } from "../dist/tools.js";

const read = (p) => JSON.parse(fs.readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const openapi = read("src/openapi.json"), pkg = read("package.json"), reg = read("server.json");
const posts = Object.entries(openapi.paths).filter(([, v]) => v.post);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
// Well-known throwaway test key; never funded.
const TEST_KEY = "0x" + "11".repeat(32);

async function mockApi() {
  const state = { mode: "402", calls: [], payTo: "0x9042807aD44963749331D9BF15Ef73c4C23A1f62" };
  const srv = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const sig = req.headers["payment-signature"];
    state.calls.push({ path: req.url, body: JSON.parse(raw || "{}"), headers: req.headers });
    const op = openapi.paths[req.url]?.post;
    const send = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
    const out = op?.responses[200].content["application/json"].example;
    if (state.mode === "free") return send(200, out, { "x-free-trial": "used", "x-free-trial-remaining": "0" });
    if (state.mode === "400") return send(400, { error: "invalid_input" });
    if (sig) return send(200, out, { "payment-response": b64({ success: true, transaction: "0x" + "ab".repeat(32), network: "eip155:8453", payer: "0x" + "22".repeat(20) }) });
    const pr = { x402Version: 2, error: "Payment required", resource: { url: "https://api.mymirai.online" + req.url, description: "t", mimeType: "application/json" },
      accepts: [{ scheme: "exact", network: "eip155:8453", amount: op["x-payment-info"].amountAtomic, asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: state.payTo, maxTimeoutSeconds: 120, extra: { name: "USD Coin", version: "2" } }] };
    send(402, pr, { "payment-required": b64(pr), "x-free-trial": "exhausted" });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  state.url = "http://127.0.0.1:" + srv.address().port;
  state.close = () => srv.close();
  return state;
}

async function connect(api, extra = {}) {
  const env = { PATH: process.env.PATH, MIRAI_API_URL: api.url, ...extra };
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env, stderr: "ignore" }));
  return client;
}
const textOf = (r) => r.content.map((c) => c.text).join("\n");

test("package and registry metadata agree", () => {
  assert.equal(reg.version, pkg.version);
  assert.equal(reg.packages[0].version, pkg.version);
  assert.equal(reg.packages[0].identifier, pkg.name);
  assert.equal(reg.name, pkg.mcpName);
  assert.ok(reg.description.length <= 100);
  assert.equal(pkg.license, "MIT");
});

test("all 18 tools are listed with guidance, parameters and valid examples", async () => {
  const api = await mockApi();
  const c = await connect(api);
  try {
    assert.equal(c.getServerVersion().version, pkg.version);
    const { tools } = await c.listTools();
    assert.equal(tools.length, 18);
    assert.equal(posts.length, 18);
    for (const t of tools) {
      const [, item] = posts.find(([, v]) => v.post.summary === t.title);
      const schema = item.post.requestBody.content["application/json"].schema;
      assert.deepEqual(t.inputSchema, schema);
      for (const part of ["When to call:", "Not for:", "Parameters:", "Returns:", "Examples:", t.name === "ru_text_rewrite" ? "Always paid" : "First call free"]) assert.ok(t.description.includes(part), t.name + " " + part);
      for (const k of Object.keys(schema.properties)) assert.ok(t.description.includes("- " + k + " ("), t.name + "." + k);
      assert.ok(t.description.includes("$" + item.post["x-payment-info"].price.amount + " USDC"));
      const ex = GUIDES[t.name].extraExample;
      if (ex) for (const k of Object.keys(ex)) assert.ok(k in schema.properties, t.name + " example " + k);
    }
  } finally { await c.close(); api.close(); }
});

test("without a wallet: free call, then 402 terms, then API errors", async () => {
  const api = await mockApi();
  const c = await connect(api);
  try {
    api.mode = "free";
    const free = await c.callTool({ name: "hash_compute", arguments: { text: "abc" } });
    assert.ok(!free.isError);
    assert.ok(free.structuredContent.hashes);
    assert.match(textOf(free), /one free call/);
    assert.deepEqual(api.calls[0].body, { text: "abc" });
    assert.equal(api.calls[0].path, "/v1/hash/compute");
    api.mode = "402";
    const paid = await c.callTool({ name: "fx_rates", arguments: { base: "USD" } });
    assert.equal(paid.isError, true);
    assert.match(textOf(paid), /HTTP 402/);
    assert.match(textOf(paid), /\$0\.0015/);
    assert.match(textOf(paid), /EVM_PRIVATE_KEY/);
    assert.match(textOf(paid), /already been used/);
    api.mode = "400";
    const bad = await c.callTool({ name: "fx_rates", arguments: {} });
    assert.equal(bad.isError, true);
    assert.match(textOf(bad), /invalid_input/);
    const unknown = await c.callTool({ name: "nope", arguments: {} });
    assert.match(textOf(unknown), /Unknown tool/);
  } finally { await c.close(); api.close(); }
});

test("with a wallet: signs x402 payment only for the published recipient", async () => {
  const api = await mockApi();
  const c = await connect(api, { EVM_PRIVATE_KEY: TEST_KEY });
  try {
    const r = await c.callTool({ name: "domain_info", arguments: { domain: "example.com" } });
    assert.ok(!r.isError, textOf(r));
    assert.match(textOf(r), /Settlement tx: 0xabab/);
    assert.match(api.calls[0].headers["x-wallet"], /^0x[0-9a-fA-F]{40}$/);
    assert.ok(api.calls[1].headers["payment-signature"]);
    assert.ok(!JSON.stringify(api.calls).includes(TEST_KEY.slice(2)));
    api.calls.length = 0;
    api.payTo = "0x" + "99".repeat(20);
    const refused = await c.callTool({ name: "domain_info", arguments: { domain: "example.com" } });
    assert.equal(refused.isError, true);
    assert.ok(api.calls.every((x) => !x.headers["payment-signature"]));
  } finally { await c.close(); api.close(); }
});

test("invalid key is reported", async () => {
  const api = await mockApi();
  const c = await connect(api, { EVM_PRIVATE_KEY: "nope" });
  try {
    const r = await c.callTool({ name: "tls_check", arguments: { host: "example.com" } });
    assert.match(textOf(r), /not a valid private key/);
  } finally { await c.close(); api.close(); }
});

test("CLI flags and streamable HTTP mode", async () => {
  assert.equal(execFileSync(process.execPath, ["dist/index.js", "--version"], { encoding: "utf8" }).trim(), pkg.version);
  assert.match(execFileSync(process.execPath, ["dist/index.js", "--help"], { encoding: "utf8" }), /EVM_PRIVATE_KEY/);
  const probe = http.createServer(); await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  const port = probe.address().port; await new Promise((r) => probe.close(r));
  const child = spawn(process.execPath, ["dist/index.js", "--http"], { env: { PATH: process.env.PATH, MCP_HTTP_PORT: String(port) }, stdio: ["ignore", "ignore", "pipe"] });
  try {
    await new Promise((r) => child.stderr.once("data", r));
    const base = "http://127.0.0.1:" + port;
    assert.equal((await (await fetch(base + "/health")).json()).version, pkg.version);
    assert.equal((await fetch(base + "/x")).status, 404);
    const r = await fetch(base + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }) });
    assert.equal((await r.json()).result.serverInfo.version, pkg.version);
  } finally { child.kill(); }
});
