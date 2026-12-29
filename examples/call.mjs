// npm install @x402/fetch @x402/evm viem
// EVM_PRIVATE_KEY=0x... node examples/call.mjs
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
