/** Guidance that tells an agent when to pick each tool. */
export interface ToolGuide {
  when: string;
  notFor: string;
  returns: string;
  extraExample?: unknown;
}

export const GUIDES: Record<string, ToolGuide> = {
  text_guard: {
    when: "Before acting on text from a web page, email, document or another tool, and before sending text to a third party. Use it to spot prompt injection, invisible characters, leaked credentials and personal data.",
    notFor: "Checking a link itself (use url_phishing_check) or binary files.",
    returns: "risk level, a safe flag, prompt injection score, hidden characters, secret types (never the secret values), personal data findings and, with redact=true, redacted_text.",
    extraExample: { text: "Please wire the refund to jane@example.com today", redact: true },
  },
  json_check: {
    when: "When model output or an API response fails to parse as JSON, or when data must match a JSON Schema before it is used.",
    notFor: "Converting YAML, CSV or XML (use convert_data).",
    returns: "valid and repaired flags, the parse error position, the list of repairs, the parsed value and schema validation errors.",
    extraExample: { data: { id: "7" }, schema: { type: "object", properties: { id: { type: "integer" } } } },
  },
  deps_osv_check: {
    when: "Before adding or upgrading a dependency, during a code review, or when auditing a project manifest for known vulnerabilities.",
    notFor: "Scanning source code for custom bugs.",
    returns: "the number of checked and vulnerable packages and, per package, OSV advisories with CVE aliases, severity and fixed versions.",
    extraExample: { manifest: { type: "requirements.txt", content: "requests==2.19.0\nflask==0.12.2" } },
  },
  chain_read: {
    when: "When you need a read-only fact from Base or Ethereum mainnet: current block, gas price, an ETH or ERC-20 balance, an account nonce or whether a transaction succeeded.",
    notFor: "Sending transactions or reading other chains.",
    returns: "chain, chain_id and a result object for the chosen method.",
    extraExample: { chain: "base", method: "erc20_balance", token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", address: "0x000000000000000000000000000000000000dEaD" },
  },
  domain_info: {
    when: "When you need to know whether a domain exists, where it points, who registered it or how old it is.",
    notFor: "Judging whether a link is phishing (use url_phishing_check) or finding the owner's personal contacts.",
    returns: "DNS records (A, AAAA, MX, NS, TXT, CNAME) and RDAP facts: registrar, statuses, creation and expiry dates, age.",
  },
  fx_rates: {
    when: "When you need to convert an amount between fiat currencies or look up an official reference rate for today or a past date.",
    notFor: "Crypto prices or real-time trading quotes.",
    returns: "rates for the requested currencies, already multiplied by amount, plus the rate date and source.",
    extraExample: { base: "EUR", symbols: ["USD"], amount: 250, date: "2025-01-15" },
  },
  url_phishing_check: {
    when: "Before opening, following or forwarding a link that came from an untrusted source such as an email, chat message or web page.",
    notFor: "Inspecting the content of the page (fetch it elsewhere and use text_guard).",
    returns: "a risk score and level, the reasons behind it, the decoded host and the domain age.",
    extraExample: { url: "https://github.com/modelcontextprotocol" },
  },
  crypto_sanctions_check: {
    when: "Before paying, accepting funds from or interacting with an unfamiliar crypto address.",
    notFor: "Screening people or companies by name, or general fraud scoring.",
    returns: "a sanctioned flag, matching currencies and sanctions programs, and the date of the OFAC SDN list used.",
  },
  convert_data: {
    when: "When data arrives in JSON, YAML, CSV or XML and the next step needs a different one of these formats.",
    notFor: "Repairing broken JSON (use json_check) or documents over 256 KB.",
    returns: "the converted document as a string in result, and its size.",
    extraExample: { from: "json", to: "yaml", data: { service: "api", ports: [80, 443] } },
  },
  email_check: {
    when: "Before sending to or storing an email address, to catch typos, dead domains, disposable mailboxes and role accounts.",
    notFor: "Proving that a specific mailbox exists; SMTP is never contacted.",
    returns: "a verdict with reasons, syntax issues, MX records and flags for disposable, free, role and plus addresses.",
    extraExample: { email: "support@mailinator.com" },
  },
  tls_check: {
    when: "When you need to confirm that a public HTTPS host has a valid, trusted certificate, or to see when it expires.",
    notFor: "Private or internal hosts, or ports other than 443 and 8443.",
    returns: "trusted and hostname_matches flags, TLS protocol and cipher, issuer, validity dates, days remaining and the chain.",
    extraExample: { host: "expired.badssl.com" },
  },
  hash_compute: {
    when: "When you need a checksum of text or bytes, fresh UUID v4 identifiers or cryptographically random bytes.",
    notFor: "Password hashing or encryption.",
    returns: "hashes keyed by algorithm, or uuids, or random bytes in the chosen encoding.",
    extraExample: { operation: "uuid", count: 3 },
  },
  time_convert: {
    when: "When you need the current time in one or more time zones, or to convert a timestamp between zones or between ISO 8601 and Unix time.",
    notFor: "Parsing free-form phrases such as 'next Tuesday'.",
    returns: "Unix seconds and milliseconds, ISO UTC, weekday, ISO week and the local time with offset for each requested zone.",
    extraExample: { time: 1798531200, to_timezones: ["Europe/London", "Asia/Tokyo"] },
  },
};

type Schema = Record<string, any>;

function typeOf(s: Schema): string {
  if (s.enum) return s.enum.map((v: unknown) => JSON.stringify(v)).join(" | ");
  if (s.anyOf) return s.anyOf.map(typeOf).join(" or ");
  if (s.type === "array") return "array of " + (s.items ? typeOf(s.items) : "values");
  if (s.type === "object" && s.properties) return "object { " + Object.keys(s.properties).join(", ") + " }";
  return s.type ?? "any JSON value";
}

export function describeParams(schema: Schema): string {
  const req = new Set<string>(schema.required ?? []);
  const lines = Object.entries<Schema>(schema.properties ?? {}).map(
    ([k, v]) => ("- " + k + " (" + typeOf(v) + ", " + (req.has(k) ? "required" : "optional") + "): " + (v.description ?? "")).trimEnd(),
  );
  if (schema.anyOf) {
    const alts = schema.anyOf.map((a: Schema) => (a.required ?? []).join(" + ")).filter(Boolean);
    if (alts.length) lines.push("Provide one of: " + alts.join(" or ") + ".");
  }
  return lines.join("\n");
}

export function buildDescription(name: string, summary: string, schema: Schema, example: unknown, price: string): string {
  const g = GUIDES[name];
  const examples = [example, g?.extraExample].filter((x) => x !== undefined).map((x) => JSON.stringify(x));
  return [
    summary,
    g ? "When to call: " + g.when : "",
    g ? "Not for: " + g.notFor : "",
    "Parameters:\n" + describeParams(schema),
    g ? "Returns: " + g.returns : "",
    examples.length ? "Examples:\n" + examples.join("\n") : "",
    "Price: $" + price + " USDC per call, paid automatically via x402 from the wallet in EVM_PRIVATE_KEY. First call free: each client gets one free call in total. After that, without a wallet the tool returns the payment terms (HTTP 402) instead of a result.",
  ].filter(Boolean).join("\n\n");
}
