// End-to-end check without payment: start the stdio server, list tools, call one tool with no key.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import fs from "node:fs";

const openapi = JSON.parse(fs.readFileSync(new URL("../src/openapi.json", import.meta.url), "utf8"));
const env = { ...process.env };
delete env.EVM_PRIVATE_KEY;

const transport = new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env, stderr: "pipe" });
const client = new Client({ name: "e2e-check", version: "1.0.0" });
await client.connect(transport);
const info = client.getServerVersion();
console.log("server:", JSON.stringify(info));

const { tools } = await client.listTools();
console.log("tools:", tools.length);
let schemaOk = true;
const posts = Object.entries(openapi.paths).filter(([, v]) => v.post);
for (const t of tools) {
  const match = posts.find(([, v]) => v.post.summary === t.title);
  const same = match && JSON.stringify(match[1].post.requestBody.content["application/json"].schema) === JSON.stringify(t.inputSchema);
  if (!same) schemaOk = false;
  console.log(` - ${t.name} | ${t.title} | schema==openapi: ${same ? "yes" : "NO"} | ${/\$[0-9.]+ USDC/.exec(t.description)?.[0]}`);
}

const res = await client.callTool({ name: "fx_rates", arguments: { base: "USD", symbols: ["EUR"] } });
console.log("fx_rates isError:", res.isError);
console.log("---- fx_rates reply ----");
console.log(res.content.map((c) => c.text).join("\n"));
console.log("------------------------");
const reply = res.content.map((c) => c.text).join("\n");
const ok402 = res.isError === true && /402/.test(reply) && /EVM_PRIVATE_KEY/.test(reply) && /\$0\.0015/.test(reply);

const bad = await client.callTool({ name: "no_such_tool", arguments: {} }).catch((e) => ({ isError: true, content: [{ text: String(e.message) }] }));
console.log("unknown tool ->", bad.isError, bad.content[0].text.slice(0, 120));

await client.close();
console.log(tools.length === 9 && schemaOk && ok402 ? "E2E OK" : "E2E FAILED");
process.exit(tools.length === 9 && schemaOk && ok402 ? 0 : 1);
