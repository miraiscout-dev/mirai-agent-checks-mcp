# pip install "x402[httpx,evm]"
# EVM_PRIVATE_KEY=0x... python examples/call.py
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
