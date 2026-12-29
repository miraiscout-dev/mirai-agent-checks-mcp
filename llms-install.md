# Install Mirai Agent Checks in Cline

1. Make sure Node.js 20 or newer is installed (`node --version`).
2. Add this entry to `cline_mcp_settings.json`:

```json
{
  "mcpServers": {
    "mirai-agent-checks": {
      "command": "npx",
      "args": ["-y", "@miraiscout/mirai-agent-checks-mcp"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

3. Confirm that the server starts and lists 18 tools.
4. The first tool call is free. To pay for later calls, ask the user to put the private key of a dedicated wallet holding a little USDC on Base into the server's `env` as `EVM_PRIVATE_KEY`. Never print or log that key.

To run from source instead: `npm ci && npm run build`, then use `"command": "node"` and `"args": ["<absolute path>/dist/index.js"]`.
