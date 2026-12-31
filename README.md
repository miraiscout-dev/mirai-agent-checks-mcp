# Mirai Agent Checks MCP server

[![npm](https://img.shields.io/npm/v/@miraiscout/mirai-agent-checks-mcp.svg)](https://www.npmjs.com/package/@miraiscout/mirai-agent-checks-mcp)
[![CI](https://github.com/miraiscout-dev/mirai-agent-checks-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/miraiscout-dev/mirai-agent-checks-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[![miraiscout-dev/mirai-agent-checks-mcp MCP server](https://glama.ai/mcp/servers/miraiscout-dev/mirai-agent-checks-mcp/badges/score.svg)](https://glama.ai/mcp/servers/miraiscout-dev/mirai-agent-checks-mcp)

A [Model Context Protocol](https://modelcontextprotocol.io) server that gives AI agents 18 safety checks and data lookups from **[Mirai Agent Checks](https://api.mymirai.online)**: prompt injection screening, phishing links, sanctions, dependency vulnerabilities, email, domain and TLS checks, everyday data utilities and Russian business data (Bank of Russia rates, production calendar, INN checks, text cleanup).

It runs locally over stdio (or as a local streamable HTTP server) and pays each call with the [x402](https://www.x402.org) protocol in USDC on Base, using a wallet that you control.

- **First call free.** Every client gets one free call, no wallet needed.
- No account and no API key.
- Pay per call: $0.0009 to $0.0019 USDC, and $0.10 for `ru_text_rewrite`.
- Failed requests are not charged. Request bodies are not logged by the API.
- Without a wallet, later calls answer with the exact price and the payment terms (HTTP 402).

Made by Mirai. More projects: [mymirai.ru](https://mymirai.ru/).

## Pricing and the free call

| | |
|---|---|
| First call | Free, once per client |
| Every later call | $0.0009 to $0.0019 USDC, `ru_text_rewrite` $0.10, see the table below |
| Payment | x402 v2 (v1 also accepted), USDC on Base mainnet |
| Failed requests | Not charged |

The free call is the first valid request a client sends without payment, on any of the 17 tools other than `ru_text_rewrite`, which is always paid. A client is identified by its IP address and, when a wallet is configured, by that wallet's address. The free call does not reset. After it, each call is paid through x402.

## Tools

The server provides 18 tools for API version 1.6.0. Each tool description in your MCP client also says when to call it, lists its parameters and shows example inputs.

| Tool | API endpoint | Price | What it does |
|---|---|---|---|
| `text_guard` | `POST/GET /v1/text/guard` | $0.0019 | Prompt injection, hidden Unicode, leaked secrets (type only) and personal data in untrusted text; optional redaction |
| `json_check` | `POST/GET /v1/json/check` | $0.0015 | Validate and repair malformed JSON, validate against JSON Schema |
| `deps_osv_check` | `POST/GET /v1/deps/osv` | $0.0019 | Known vulnerabilities for a package list or manifest via OSV.dev |
| `chain_read` | `POST/GET /v1/chain/read` | $0.0015 | Read-only Base and Ethereum lookups: block, gas price, ETH/ERC-20 balance, nonce, tx receipt |
| `domain_info` | `POST/GET /v1/domain/info` | $0.0017 | DNS records and RDAP registration facts for a domain (no contact data) |
| `fx_rates` | `POST/GET /v1/fx/rates` | $0.0015 | European Central Bank reference rates, latest or historical |
| `url_phishing_check` | `POST/GET /v1/url/phishing` | $0.0017 | Phishing risk score for a URL; the page itself is not downloaded |
| `crypto_sanctions_check` | `POST/GET /v1/crypto/sanctions` | $0.0015 | Check a crypto address against the OFAC SDN list |
| `convert_data` | `POST/GET /v1/convert/data` | $0.0015 | Convert between JSON, YAML, CSV and XML (up to 256 KB) |
| `email_check` | `POST/GET /v1/email/check` | $0.0015 | Email syntax and mail servers (MX); flags disposable, free and role addresses without contacting the mailbox |
| `tls_check` | `POST/GET /v1/tls/check` | $0.0015 | SSL/TLS certificate check for a public host: trust chain, host name, issuer, expiry dates and protocol |
| `hash_compute` | `POST/GET /v1/hash/compute` | $0.0015 | Compute hashes (MD5, SHA-1, SHA-2, SHA-3), generate UUID v4 values or cryptographically random bytes |
| `time_convert` | `POST/GET /v1/time/convert` | $0.0015 | Get the current time or convert ISO 8601 and Unix timestamps between IANA time zones |
| `ru_cbr_rates` | `POST/GET /v1/ru/cbr-rates` | $0.0009 | Official Bank of Russia exchange rates in rubles for a date, plus the key rate |
| `ru_calendar` | `POST/GET /v1/ru/calendar` | $0.0009 | Russian production calendar 2026-2027: check a day, count working days, add working days |
| `ru_inn_validate` | `POST/GET /v1/ru/inn-validate` | $0.0009 | Format and checksum check for INN, OGRN, OGRNIP, KPP, BIK, bank account with BIK, and SNILS |
| `ru_text_clean` | `POST/GET /v1/ru/text-clean` | $0.0019 | Russian typography cleanup, optional yo handling and a dictionary search for bureaucratic phrases |
| `ru_text_rewrite` | `POST/GET /v1/ru/text-rewrite` | $0.10 | Rewrite Russian text in plain language without bureaucratese, keeping facts, numbers and names (always paid) |

### Russian tools

- **ru_cbr_rates** reads cbr.ru and caches the answers. Pass `date` (YYYY-MM-DD, default today in Moscow) and optional `codes`.
- **ru_calendar** is compiled from articles 95 and 112 of the Russian Labour Code and Government resolutions No. 1466 of 24.09.2025 and No. 1187 of 17.09.2026. Pass `date` alone to check a day, add `to` to count working days, or add `days` to shift by working days.
- **ru_inn_validate** works offline and never queries a registry. For `type: "account"` also pass `bik`.
- **ru_text_clean** accepts up to 20,000 characters. Set `apply_replacements: true` to apply only the replacements marked safe.
- **ru_text_rewrite** uses a language model to rewrite up to 6,000 characters in `neutral`, `business` or `simple` style. It is always paid: the free first call does not apply. If the model fails, the call is not charged. The text is processed by a third-party model provider.

Input schemas come from the API's [openapi.json](https://api.mymirai.online/openapi.json).

## Install

Requires Node.js 20 or newer.

### npx

```bash
npx -y @miraiscout/mirai-agent-checks-mcp
```

Use the same configuration in any MCP client:

```json
{
  "mcpServers": {
    "mirai-agent-checks": {
      "command": "npx",
      "args": ["-y", "@miraiscout/mirai-agent-checks-mcp"],
      "env": {
        "EVM_PRIVATE_KEY": "0xYOUR_WALLET_PRIVATE_KEY"
      }
    }
  }
}
```

Leave out the `env` block to try the free call without a wallet.

### Claude Desktop

Open **Settings → Developer → Edit Config** and add the configuration above to `claude_desktop_config.json`, then restart Claude Desktop.

### Cursor

Add the configuration above to `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project).

### Cline

In Cline, open **MCP Servers → Configure → Configure MCP Servers** and add the configuration above to `cline_mcp_settings.json`. You can also ask Cline to install this server from the repository URL; see [llms-install.md](llms-install.md).

### Docker

```bash
docker build -t mirai-agent-checks-mcp .
docker run -i --rm -e EVM_PRIVATE_KEY mirai-agent-checks-mcp
```

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `EVM_PRIVATE_KEY` | unset | Private key of **your** wallet holding USDC on Base. Used only locally to sign x402 payments. Use a dedicated wallet with a small balance. |
| `MIRAI_API_URL` | `https://api.mymirai.online` | API base URL. If the default host cannot be reached, the server retries the reserve host `https://x402.78-17-161-241.sslip.io`. |
| `MIRAI_MAX_PRICE_USD` | `0.01` (`0.10` for `ru_text_rewrite`) | Maximum price per call the server will pay. |
| `MIRAI_TIMEOUT_MS` | `60000` | Request timeout. |
| `MCP_HTTP_HOST`, `MCP_HTTP_PORT` | `127.0.0.1`, `3333` | Bind address for `--http`. |

## Payment safety

The server signs a payment only when the service asks for USDC on Base mainnet, names the published recipient `0x9042807aD44963749331D9BF15Ef73c4C23A1f62`, and asks for no more than the per-call cap. The private key never leaves your machine and is never printed. Only the wallet's public address is sent, in the `X-Wallet` header, to identify the client for the free call.

## Call the API directly

Every endpoint accepts `POST` with a JSON body or `GET` with the same parameters in the query string.

### curl (free first call)

```bash
curl -i https://api.mymirai.online/v1/hash/compute \
  -H 'content-type: application/json' \
  -d '{"text":"abc"}'

curl -i 'https://api.mymirai.online/v1/hash/compute?text=abc&algorithms=sha256,sha512'
```

The free response carries `X-Free-Trial: used` and `X-Free-Trial-Remaining: 0`. Later requests get `402 Payment Required`.

### JavaScript

```bash
npm install @x402/fetch @x402/evm viem
```

```js
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";

const base = process.env.MIRAI_API_URL || "https://api.mymirai.online";
const account = privateKeyToAccount(process.env.EVM_PRIVATE_KEY);
const client = new x402Client()
  .register("eip155:8453", new ExactEvmScheme(account))
  // Pay at most 0.01 USDC per call.
  .registerPolicy((_version, reqs) => reqs.filter((r) => BigInt(r.amount) <= 10000n));
const payFetch = wrapFetchWithPayment(fetch, client);

const res = await payFetch(base + "/v1/url/phishing", {
  method: "POST",
  headers: { "content-type": "application/json", "x-wallet": account.address },
  body: JSON.stringify({ url: "https://paypa1-login.top/" }),
});
console.log(res.status, res.headers.get("x-free-trial") ?? "paid", await res.json());
```

Legacy x402 v1 clients work too:

```js
// npm install x402-fetch@1.2.0 viem
import { wrapFetchWithPayment, createSigner } from "x402-fetch";

const signer = await createSigner("base", process.env.EVM_PRIVATE_KEY);
const payFetch = wrapFetchWithPayment(fetch, signer, 10000n); // at most 0.01 USDC
const res = await payFetch("https://api.mymirai.online/v1/fx/rates?base=USD&symbols=EUR,GBP");
console.log(await res.json());
```

### Python

```bash
pip install "x402[httpx,evm]"
```

```python
import asyncio
import os

from eth_account import Account
from x402 import x402Client
from x402.http.clients import x402HttpxClient
from x402.mechanisms.evm import EthAccountSigner
from x402.mechanisms.evm.exact.register import register_exact_evm_client

BASE = os.environ.get("MIRAI_API_URL", "https://api.mymirai.online")


def at_most_one_cent(_version, reqs):
    # Pay at most 0.01 USDC per call.
    return [r for r in reqs if int(r.amount) <= 10_000]


async def main():
    account = Account.from_key(os.environ["EVM_PRIVATE_KEY"])
    client = x402Client()
    register_exact_evm_client(client, EthAccountSigner(account), networks="eip155:8453", policies=[at_most_one_cent])
    async with x402HttpxClient(client, timeout=60) as http:
        res = await http.post(
            BASE + "/v1/url/phishing",
            json={"url": "https://paypa1-login.top/"},
            headers={"X-Wallet": account.address},
        )
        print(res.status_code, res.headers.get("x-free-trial", "paid"), res.json())


asyncio.run(main())
```

Both examples are in [examples/](examples).

## Streamable HTTP mode

```bash
npx -y @miraiscout/mirai-agent-checks-mcp --http
# MCP endpoint: http://127.0.0.1:3333/mcp   (stateless streamable HTTP)
# Health:       http://127.0.0.1:3333/health
```

This mode is meant for local use. If you expose it to a network, put it behind your own authentication.

## Response without a wallet

After the free call has been used:

```
Payment required (HTTP 402): "Foreign exchange rates (ECB)" costs $0.0015 USDC per call on Base (x402).
No wallet is configured: the EVM_PRIVATE_KEY environment variable is not set, so this call was not paid and not executed.
The one free call for this client has already been used.
```

## Try it on Glama

The server is listed on [Glama](https://glama.ai/mcp/servers/miraiscout-dev/mirai-agent-checks-mcp). There you can browse its tools, check its quality score and test it online with the [MCP Inspector](https://glama.ai/mcp/inspector) before installing.

## Development

```bash
npm ci
npm test                    # builds and runs offline tests against a mock API
MIRAI_LIVE=1 npm run test:live   # optional check against the real API, never pays
```

## Links

- Portfolio and other projects by Mirai: https://mymirai.ru/
- API: https://api.mymirai.online
- Overview: https://api.mymirai.online/v1
- llms.txt: https://api.mymirai.online/llms.txt
- OpenAPI: https://api.mymirai.online/openapi.json

## License

[MIT](LICENSE)
