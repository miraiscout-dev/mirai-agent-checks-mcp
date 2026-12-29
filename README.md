# Mirai Agent Checks MCP server

[![npm](https://img.shields.io/npm/v/@miraiscout/mirai-agent-checks-mcp.svg)](https://www.npmjs.com/package/@miraiscout/mirai-agent-checks-mcp)

A [Model Context Protocol](https://modelcontextprotocol.io) server that exposes the 13 paid endpoints of **[Mirai Agent Checks](https://api.mymirai.online)** as MCP tools. It runs locally over stdio (or as a local streamable HTTP server) and pays each call with the [x402](https://www.x402.org) protocol in USDC on Base, using a wallet that you control.

- No account and no API key.
- Pay per call: $0.0015 to $0.0019 USDC.
- Failed requests are not charged. Request bodies are not logged by the API.
- Without a wallet, every tool still answers with the exact price and the payment terms (HTTP 402), so an agent can see what a call would cost.

## Tools

The server provides 13 tools, matching API version 1.3.0.

| Tool | API endpoint | Price | What it does |
|---|---|---|---|
| `text_guard` | `POST /v1/text/guard` | $0.0019 | Prompt injection, hidden Unicode, leaked secrets (type only) and personal data in untrusted text; optional redaction |
| `json_check` | `POST /v1/json/check` | $0.0015 | Validate and repair malformed JSON, validate against JSON Schema |
| `deps_osv_check` | `POST /v1/deps/osv` | $0.0019 | Known vulnerabilities for a package list or manifest via OSV.dev |
| `chain_read` | `POST /v1/chain/read` | $0.0015 | Read-only Base and Ethereum lookups: block, gas price, ETH/ERC-20 balance, nonce, tx receipt |
| `domain_info` | `POST /v1/domain/info` | $0.0017 | DNS records and RDAP registration facts for a domain (no contact data) |
| `fx_rates` | `POST /v1/fx/rates` | $0.0015 | European Central Bank reference rates, latest or historical |
| `url_phishing_check` | `POST /v1/url/phishing` | $0.0017 | Phishing risk score for a URL; the page itself is not downloaded |
| `crypto_sanctions_check` | `POST /v1/crypto/sanctions` | $0.0015 | Check a crypto address against the OFAC SDN list |
| `convert_data` | `POST /v1/convert/data` | $0.0015 | Convert between JSON, YAML, CSV and XML (up to 256 KB) |
| `email_check` | `POST /v1/email/check` | $0.0015 | Email syntax and mail servers (MX); flags disposable, free and role addresses without contacting the mailbox |
| `tls_check` | `POST /v1/tls/check` | $0.0015 | SSL/TLS certificate check for a public host: trust chain, host name, issuer, expiry dates and protocol |
| `hash_compute` | `POST /v1/hash/compute` | $0.0015 | Compute hashes (MD5, SHA-1, SHA-2, SHA-3), generate UUID v4 values or cryptographically random bytes |
| `time_convert` | `POST /v1/time/convert` | $0.0015 | Get the current time or convert ISO 8601 and Unix timestamps between IANA time zones |

Input schemas are taken from the API's [openapi.json](https://api.mymirai.online/openapi.json).

## Install and configure

Requires Node.js 20 or newer.

### Claude Desktop

Add to `claude_desktop_config.json`:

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

### Cursor

Add to `.cursor/mcp.json`:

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

Leave out the `env` block to run without a wallet: tools then return the payment terms instead of results.

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `EVM_PRIVATE_KEY` | unset | Private key of **your** wallet holding USDC on Base. Used only locally to sign x402 payments. Use a dedicated wallet with a small balance. |
| `MIRAI_API_URL` | `https://api.mymirai.online` | API base URL. If the default host cannot be reached, the server retries the reserve host `https://x402.78-17-161-241.sslip.io`. |
| `MIRAI_MAX_PRICE_USD` | `0.01` | Maximum price per call the server will pay. |
| `MIRAI_TIMEOUT_MS` | `60000` | Request timeout. |
| `MCP_HTTP_HOST`, `MCP_HTTP_PORT` | `127.0.0.1`, `3333` | Bind address for `--http`. |

## Payment safety

The server signs a payment only when the service asks for USDC on Base mainnet, names the published recipient `0x9042807aD44963749331D9BF15Ef73c4C23A1f62`, and asks for no more than the per-call cap. The private key never leaves your machine and is never printed.

## Streamable HTTP mode

```bash
npx -y @miraiscout/mirai-agent-checks-mcp --http
# MCP endpoint: http://127.0.0.1:3333/mcp   (stateless streamable HTTP)
# Health:       http://127.0.0.1:3333/health
```

This mode is meant for local use. If you expose it to a network, put it behind your own authentication.

## Response without a wallet

```
Payment required (HTTP 402): "Foreign exchange rates (ECB)" costs $0.0015 USDC per call on Base (x402).
No wallet is configured: the EVM_PRIVATE_KEY environment variable is not set, so this call was not paid and not executed.

How to pay:
1. Use a dedicated EVM wallet with a small balance of USDC on Base. ...
2. Set the MCP server environment variable EVM_PRIVATE_KEY ...
3. Restart the MCP client ...
```

## Development

```bash
npm install
npm run build
npm test        # builds, starts the stdio server, lists all tools and calls five of them without a key
```

The test makes unpaid requests only; it never signs a payment.

## Links

- API: https://api.mymirai.online
- llms.txt: https://api.mymirai.online/llms.txt
- OpenAPI: https://api.mymirai.online/openapi.json

## License

MIT
