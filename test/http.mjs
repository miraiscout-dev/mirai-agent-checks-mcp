import { spawn } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const env = { ...process.env, MCP_HTTP_PORT: "3399" };
delete env.EVM_PRIVATE_KEY;
const child = spawn(process.execPath, ["dist/index.js", "--http"], { env, stdio: ["ignore", "ignore", "pipe"] });
child.stderr.on("data", (d) => process.stderr.write(d));
await new Promise((r) => setTimeout(r, 1500));
const H = { "content-type": "application/json", accept: "application/json, text/event-stream" };
async function rpc(body) {
  const r = await fetch("http://127.0.0.1:3399/mcp", { method: "POST", headers: H, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
}
const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
console.log("init", init.status, init.json.result?.serverInfo?.name);
const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
console.log("tools", list.status, list.json.result?.tools?.length);
const call = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "domain_info", arguments: { domain: "example.com" } } });
console.log("call", call.status, "isError", call.json.result?.isError);
console.log(call.json.result?.content?.[0]?.text?.split("\n").slice(0, 2).join(" | "));
const health = await (await fetch("http://127.0.0.1:3399/health")).json();
console.log("health", JSON.stringify(health));
child.kill();

// invalid key over stdio
const env2 = { ...process.env, EVM_PRIVATE_KEY: "not-a-key" };
const c = new Client({ name: "t", version: "1" });
await c.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env: env2, stderr: "pipe" }));
const r2 = await c.callTool({ name: "fx_rates", arguments: { base: "USD" } });
console.log("invalid key:", r2.isError, r2.content[0].text.split("\n")[1]);
await c.close();
