#!/usr/bin/env node
/**
 * Mirai Agent Checks MCP server.
 * Exposes the 18 paid endpoints of https://api.mymirai.online as MCP tools.
 * Payment: x402 (USDC on Base), signed locally with the user's own key from EVM_PRIVATE_KEY.
 */
import { readFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { x402Client, wrapFetchWithPayment, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";
import { buildDescription } from "./tools.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  name: string;
  version: string;
};
const openapi = JSON.parse(readFileSync(new URL("./openapi.json", import.meta.url), "utf8")) as OpenApi;

type JsonSchema = Record<string, unknown>;
interface OpenApi {
  info: { title: string; version: string; description?: string };
  paths: Record<
    string,
    {
      post?: {
        operationId: string;
        summary: string;
        description: string;
        tags?: string[];
        "x-payment-info"?: { price?: { amount?: string }; amountAtomic?: string };
        requestBody: { content: { "application/json": { schema: JsonSchema; example?: unknown } } };
      };
    }
  >;
}

const DEFAULT_BASE = "https://api.mymirai.online";
const FALLBACK_BASE = "https://x402.78-17-161-241.sslip.io";
const BASE_URL = (process.env.MIRAI_API_URL || DEFAULT_BASE).replace(/\/+$/, "");
const EXPECTED_NETWORK = "eip155:8453";
const EXPECTED_ASSET = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"; // USDC on Base
const EXPECTED_PAY_TO = "0x9042807ad44963749331d9bf15ef73c4c23a1f62";
const TIMEOUT_MS = Number(process.env.MIRAI_TIMEOUT_MS || 60000);

const TOOL_NAMES: Record<string, string> = {
  "/v1/text/guard": "text_guard",
  "/v1/json/check": "json_check",
  "/v1/deps/osv": "deps_osv_check",
  "/v1/chain/read": "chain_read",
  "/v1/domain/info": "domain_info",
  "/v1/fx/rates": "fx_rates",
  "/v1/url/phishing": "url_phishing_check",
  "/v1/crypto/sanctions": "crypto_sanctions_check",
  "/v1/convert/data": "convert_data",
  "/v1/email/check": "email_check",
  "/v1/tls/check": "tls_check",
  "/v1/hash/compute": "hash_compute",
  "/v1/time/convert": "time_convert",
  "/v1/ru/cbr-rates": "ru_cbr_rates",
  "/v1/ru/calendar": "ru_calendar",
  "/v1/ru/inn-validate": "ru_inn_validate",
  "/v1/ru/text-clean": "ru_text_clean",
  "/v1/ru/text-rewrite": "ru_text_rewrite",
};

interface ToolDef {
  name: string;
  path: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  priceUsd: string;
  amountAtomic: string;
}

const TOOLS: ToolDef[] = [];
for (const [path, item] of Object.entries(openapi.paths)) {
  const post = item.post;
  if (!post || !TOOL_NAMES[path]) continue;
  const price = post["x-payment-info"]?.price?.amount ?? "?";
  const desc = post.description.replace(/\s*Call it with POST and a JSON body;.*$/s, "").trim();
  TOOLS.push({
    name: TOOL_NAMES[path],
    path,
    title: post.summary,
    description: buildDescription(TOOL_NAMES[path], desc, post.requestBody.content["application/json"].schema, post.requestBody.content["application/json"].example, price),
    inputSchema: post.requestBody.content["application/json"].schema,
    priceUsd: price,
    amountAtomic: post["x-payment-info"]?.amountAtomic ?? "",
  });
}

// ---------- wallet ----------
type KeyState = { kind: "none" } | { kind: "invalid" } | { kind: "ok"; key: `0x${string}` };

function readKey(): KeyState {
  const raw = (process.env.EVM_PRIVATE_KEY || "").trim();
  if (!raw) return { kind: "none" };
  const hex = raw.startsWith("0x") ? raw : `0x${raw}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) return { kind: "invalid" };
  return { kind: "ok", key: hex as `0x${string}` };
}

const payingFetches = new Map<string, typeof fetch>();
// The rewrite tool costs $0.10; every other tool keeps the $0.01 cap.
const REWRITE_PATH = "/v1/ru/text-rewrite";
let payerAddress: string | null = null;

function getPayingFetch(path: string): typeof fetch | null {
  const ks = readKey();
  if (ks.kind !== "ok") return null;
  const capKey = path === REWRITE_PATH ? "rewrite" : "default";
  const cached = payingFetches.get(capKey);
  if (cached) return cached;
  const account = privateKeyToAccount(ks.key);
  payerAddress = account.address;
  const cap = capKey === "rewrite" ? 100000n : 10000n;
  const maxUsd = (process.env.MIRAI_MAX_PRICE_USD ? `${process.env.MIRAI_MAX_PRICE_USD}` : capKey === "rewrite" ? "$0.10" : "$0.01") as `${string}`;
  const client = new x402Client()
    .register(EXPECTED_NETWORK, new ExactEvmScheme(account))
    .setSpendControls({ maxAmountPerPayment: maxUsd })
    // Only pay the published recipient, in USDC on Base, and never more than the tool's cap.
    .registerPolicy((_version, reqs) =>
      reqs.filter((r) => {
        const rr = r as unknown as { network: string; asset: string; payTo: string; amount?: string; maxAmountRequired?: string };
        const net = String(rr.network);
        const netOk = net === EXPECTED_NETWORK || net === "base";
        const assetOk = String(rr.asset).toLowerCase() === EXPECTED_ASSET;
        const toOk = String(rr.payTo).toLowerCase() === EXPECTED_PAY_TO;
        let amt = 0n;
        try {
          amt = BigInt(String(rr.amount ?? rr.maxAmountRequired ?? "0"));
        } catch {
          return false;
        }
        return netOk && assetOk && toOk && amt <= cap;
      }),
    );
  const pf = wrapFetchWithPayment(fetch, client) as typeof fetch;
  payingFetches.set(capKey, pf);
  return pf;
}

// ---------- HTTP ----------
async function postJson(base: string, path: string, body: unknown, f: typeof fetch): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await f(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": `${pkg.name}/${pkg.version} (MCP)`,
        ...(payerAddress ? { "x-wallet": payerAddress } : {}),
      },
      body: JSON.stringify(body ?? {}),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

async function callApi(path: string, body: unknown, f: typeof fetch): Promise<Response> {
  try {
    return await postJson(BASE_URL, path, body, f);
  } catch (err) {
    if (BASE_URL === DEFAULT_BASE && !(path === REWRITE_PATH && f !== fetch)) return await postJson(FALLBACK_BASE, path, body, f);
    throw err;
  }
}

interface Accept {
  scheme?: string;
  network?: string;
  amount?: string;
  maxAmountRequired?: string;
  asset?: string;
  payTo?: string;
}

function parsePaymentRequired(res: Response, bodyText: string): { accepts: Accept[]; error?: string } {
  const hdr = res.headers.get("payment-required");
  if (hdr) {
    try {
      const j = JSON.parse(Buffer.from(hdr, "base64").toString("utf8"));
      if (Array.isArray(j.accepts)) return { accepts: j.accepts, error: j.error };
    } catch {
      /* fall through to body */
    }
  }
  try {
    const j = JSON.parse(bodyText);
    if (Array.isArray(j.accepts)) return { accepts: j.accepts, error: j.error };
  } catch {
    /* ignore */
  }
  return { accepts: [] };
}

function usd(atomic: string | undefined): string {
  if (!atomic) return "?";
  const n = Number(atomic) / 1e6;
  return n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

function paymentNeededMessage(tool: ToolDef, res: Response, bodyText: string, reason: string): string {
  const pr = parsePaymentRequired(res, bodyText);
  const a = pr.accepts[0];
  const price = a ? usd(a.amount ?? a.maxAmountRequired) : tool.priceUsd;
  return [
    `Payment required (HTTP 402): "${tool.title}" costs $${price} USDC per call on Base (x402).`,
    reason,
    res.headers.get("x-free-trial") === "exhausted" ? "The one free call for this client has already been used." : "",
    "",
    "How to pay:",
    "1. Use a dedicated EVM wallet with a small balance of USDC on Base. The payer does not need ETH: x402 exact payments are settled by the facilitator.",
    "2. Set the MCP server environment variable EVM_PRIVATE_KEY to that wallet's private key (0x followed by 64 hex characters).",
    "3. Restart the MCP client so the server picks up the variable, then call the tool again. The key stays on your machine and is used only to sign the payment.",
    "",
    "Payment terms from the service:",
    `  network: ${a?.network ?? EXPECTED_NETWORK} (Base mainnet)`,
    `  asset: USDC ${a?.asset ?? "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"}`,
    `  amount: ${a?.amount ?? a?.maxAmountRequired ?? tool.amountAtomic} atomic units ($${price})`,
    `  payTo: ${a?.payTo ?? "0x9042807aD44963749331D9BF15Ef73c4C23A1f62"}`,
    `  endpoint: POST ${BASE_URL}${tool.path}`,
    "Docs: https://api.mymirai.online/llms.txt and https://api.mymirai.online/openapi.json",
  ].join("\n");
}

function text(s: string, isError = false): CallToolResult {
  return { content: [{ type: "text", text: s }], ...(isError ? { isError: true } : {}) };
}

async function runTool(tool: ToolDef, args: unknown): Promise<CallToolResult> {
  const ks = readKey();
  const payer = getPayingFetch(tool.path);
  let res: Response;
  try {
    res = await callApi(tool.path, args, payer ?? fetch);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (payer && /402|payment/i.test(msg)) {
      return text(
        `The payment for "${tool.title}" could not be created or was rejected: ${msg}\nCheck that the wallet in EVM_PRIVATE_KEY holds enough USDC on Base.`,
        true,
      );
    }
    return text(`Could not reach Mirai Agent Checks at ${BASE_URL}: ${msg}`, true);
  }
  const bodyText = await res.text();

  if (res.status === 402) {
    let reason: string;
    if (ks.kind === "none") {
      reason =
        "No wallet is configured: the EVM_PRIVATE_KEY environment variable is not set, so this call was not paid and not executed.";
    } else if (ks.kind === "invalid") {
      reason =
        "EVM_PRIVATE_KEY is set but is not a valid private key (expected 0x followed by 64 hex characters), so this call was not paid.";
    } else {
      const pr = parsePaymentRequired(res, bodyText);
      reason = `A wallet is configured (${payerAddress ?? "address unavailable"}), but the service still answered 402${
        pr.error ? `: ${pr.error}` : ""
      }. Usually this means the wallet has too little USDC on Base, or the payment terms did not match the expected recipient.`;
    }
    return text(paymentNeededMessage(tool, res, bodyText, reason), true);
  }

  if (res.status === 200) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      parsed = undefined;
    }
    const out: CallToolResult = {
      content: [{ type: "text", text: parsed === undefined ? bodyText : JSON.stringify(parsed, null, 2) }],
    };
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      out.structuredContent = parsed as Record<string, unknown>;
    }
    if (res.headers.get("x-free-trial") === "used") {
      out.content.push({ type: "text", text: "This was the one free call for this client. Later calls are paid via x402." });
    }
    const prh = res.headers.get("payment-response") || res.headers.get("x-payment-response");
    if (prh) {
      try {
        const settle = decodePaymentResponseHeader(prh) as { transaction?: string; network?: string };
        if (settle?.transaction) {
          out.content.push({
            type: "text",
            text: `Paid via x402. Settlement tx: ${settle.transaction} (${settle.network ?? EXPECTED_NETWORK}).`,
          });
        }
      } catch {
        /* ignore undecodable receipt */
      }
    }
    return out;
  }

  return text(`Mirai Agent Checks answered HTTP ${res.status} for ${tool.path}:\n${bodyText.slice(0, 4000)}`, true);
}

// ---------- MCP ----------
export function createMcpServer(): Server {
  const server = new Server(
    { name: pkg.name, version: pkg.version, title: "Mirai Agent Checks" },
    {
      capabilities: { tools: {} },
      instructions:
        "Tools of the Mirai Agent Checks API (https://api.mymirai.online). Each call is paid per request in USDC on Base via x402, signed with the wallet in EVM_PRIVATE_KEY. Prices: $0.0009 to $0.0019 per call, and $0.10 for ru_text_rewrite. First call free: one free call per client, once, except ru_text_rewrite, which is always paid. Failed requests are not charged.",
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema as { type: "object" },
      annotations: {
        title: t.title,
        readOnlyHint: true,
        destructiveHint: false,
        // Random values and the current time differ between calls.
        idempotentHint: t.name !== "hash_compute" && t.name !== "time_convert",
        openWorldHint: true,
      },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const tool = TOOLS.find((t) => t.name === req.params.name);
    if (!tool) return text(`Unknown tool: ${req.params.name}`, true);
    return runTool(tool, req.params.arguments ?? {});
  });

  return server;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 2_000_000) throw new Error("body too large");
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function startHttp(): Promise<void> {
  const host = process.env.MCP_HTTP_HOST || "127.0.0.1";
  const port = Number(process.env.MCP_HTTP_PORT || process.env.PORT || 3333);
  const http = createHttpServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || host}`);
    if (url.pathname === "/health") {
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ status: "ok", name: pkg.name, version: pkg.version }));
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "not found, use /mcp" }));
      return;
    }
    try {
      // Stateless streamable HTTP: one server and transport per request.
      const server = createMcpServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => {
        transport.close().catch(() => undefined);
        server.close().catch(() => undefined);
      });
      await server.connect(transport);
      const body = req.method === "POST" ? await readBody(req) : undefined;
      await transport.handleRequest(req, res, body);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(400, { "content-type": "application/json" }).end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32700, message: err instanceof Error ? err.message : "bad request" },
            id: null,
          }),
        );
      }
    }
  });
  http.listen(port, host, () => {
    console.error(`${pkg.name} ${pkg.version}: streamable HTTP MCP on http://${host}:${port}/mcp`);
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--version") || args.includes("-v")) {
    console.log(pkg.version);
    return;
  }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`${pkg.name} ${pkg.version}
MCP server for Mirai Agent Checks (https://api.mymirai.online).

Usage:
  mirai-agent-checks-mcp            stdio transport (default)
  mirai-agent-checks-mcp --http     streamable HTTP transport on MCP_HTTP_HOST:MCP_HTTP_PORT (default 127.0.0.1:3333, path /mcp)

Environment:
  EVM_PRIVATE_KEY     private key of the user's wallet holding USDC on Base; without it the first call is free and later calls return the 402 payment terms
  MIRAI_API_URL       API base URL (default ${DEFAULT_BASE})
  MIRAI_MAX_PRICE_USD per-call spending cap in USD (default 0.01)
  MIRAI_TIMEOUT_MS    request timeout (default 60000)`);
    return;
  }
  if (args.includes("--http") || process.env.MCP_TRANSPORT === "http") {
    await startHttp();
    return;
  }
  const server = createMcpServer();
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
