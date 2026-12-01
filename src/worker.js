import { createPublicClient, createWalletClient, http, keccak256, encodeAbiParameters, parseAbi, parseAbiItem, isAddress, getAddress, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createRemoteJWKSet, jwtVerify } from "jose";

export const elysium = defineChain({
  id: 99901, name: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
});

const ABI = parseAbi([
  "function deposit(bytes32 xUserIdHash) payable returns (uint256)",
  "function claim(bytes32 xUserIdHash, address to, uint256[] ids, uint256 deadline, bytes signature) returns (uint256)",
  "function refund(uint256[] ids)",
  "function nonces(bytes32) view returns (uint256)",
  "function pending(bytes32) view returns (uint256)",
  "function paused() view returns (bool)",
  "function totalVolume() view returns (uint256)",
  "function totalClaimed() view returns (uint256)",
  "function tipCount() view returns (uint256)",
  "function getTips(uint256[] ids) view returns ((bytes32 xUserIdHash,address payer,uint64 expiry,uint8 status,uint256 amount)[])",
]);
const TIPPED = parseAbiItem("event Tipped(uint256 indexed id, bytes32 indexed xUserIdHash, address indexed payer, uint256 amount, uint256 fee, uint64 expiry)");
const CLAIMED = parseAbiItem("event Claimed(uint256 indexed id, bytes32 indexed xUserIdHash, address indexed to, uint256 amount)");

export const hashXUserId = (id) => keccak256(encodeAbiParameters([{ type: "uint64" }], [BigInt(id)]));

const json = (b, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(b, (_, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status, headers: { "content-type": "application/json", "cache-control": cache },
  });

const pub = (env) => createPublicClient({ chain: elysium, transport: http(env.RPC_URL || elysium.rpcUrls.default.http[0]) });

// ------------------------------------------------------------------ X resolver
const big = (u) => (u || "").replace(/_normal(\.\w+)$/, "_400x400$1");
export function parseQuery(q) {
  q = String(q || "").trim();
  const m = q.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:\/status\/(\d+))?/i);
  if (m) return { handle: m[1], statusId: m[2] || null };
  const h = q.replace(/^@/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(h) ? { handle: h, statusId: null } : null;
}
async function getJson(url) {
  const r = await fetch(url, { headers: { "user-agent": "ping-resolver/1.0" }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw Object.assign(new Error("upstream"), { status: r.status });
  return r.json();
}
async function resolve(env, q) {
  const p = parseQuery(q);
  if (!p) throw Object.assign(new Error("invalid"), { code: 400 });
  const key = p.statusId ? `s:${p.statusId}` : `h:${p.handle.toLowerCase()}`;
  const hit = env.KV && (await env.KV.get(key, "json"));
  if (hit) return hit;
  let prof = null;
  try {
    if (p.statusId) {
      const j = await getJson(`https://api.fxtwitter.com/status/${p.statusId}`);
      const u = j.tweet?.author;
      if (u?.id) prof = { id: String(u.id), handle: u.screen_name, name: u.name, avatar: big(u.avatar_url) };
    } else {
      const j = await getJson(`https://api.fxtwitter.com/${p.handle}`);
      if (j.user?.id) prof = { id: String(j.user.id), handle: j.user.screen_name, name: j.user.name, avatar: big(j.user.avatar_url) };
    }
  } catch {}
  if (!prof && !p.statusId) {
    try {
      const v = await getJson(`https://api.vxtwitter.com/${p.handle}`);
      if (v.id) prof = { id: String(v.id), handle: v.screen_name, name: v.name || v.screen_name, avatar: big(v.profile_image_url) };
    } catch {}
  }
  if (!prof || !/^\d{1,20}$/.test(prof.id)) throw Object.assign(new Error("X account not found"), { code: 404 });
  prof.hash = hashXUserId(prof.id);
  if (env.KV) {
    await env.KV.put(key, JSON.stringify(prof), { expirationTtl: 6 * 3600 });
    await env.KV.put(`x:${prof.hash}`, JSON.stringify(prof)); // label for the feed, kept
  }
  return prof;
}

// ------------------------------------------------------------------ chain reads
async function logs(env, event, args) {
  const c = pub(env);
  const to = await c.getBlockNumber();
  const from = BigInt(env.DEPLOY_BLOCK || 0);
  const out = [];
  // Elysium caps eth_getLogs at 10k results; topic-filtered, chunked by 200k blocks.
  for (let b = to; b >= from && out.length < 2000; b -= 200000n) {
    const lo = b - 199999n > from ? b - 199999n : from;
    out.push(...(await c.getLogs({ address: env.ESCROW, event, args, fromBlock: lo, toBlock: b })));
    if (lo === from) break;
  }
  return out;
}

async function feed(env, ctx) {
  const cache = caches.default, key = new Request("https://ping.cache/feed");
  const hit = await cache.match(key);
  if (hit) return hit;
  if (!env.ESCROW) return json({ live: false, tips: [] });
  const c = pub(env);
  const [tipped, claimed, totalVolume, totalClaimed] = await Promise.all([
    logs(env, TIPPED), logs(env, CLAIMED),
    c.readContract({ address: env.ESCROW, abi: ABI, functionName: "totalVolume" }),
    c.readContract({ address: env.ESCROW, abi: ABI, functionName: "totalClaimed" }),
  ]);
  const claimedIds = new Set(claimed.map((l) => l.args.id.toString()));
  tipped.sort((a, b) => Number(b.blockNumber - a.blockNumber) || b.logIndex - a.logIndex);
  const top = tipped.slice(0, 40);
  const labels = {};
  await Promise.all([...new Set(top.map((l) => l.args.xUserIdHash))].map(async (h) => (labels[h] = env.KV ? await env.KV.get(`x:${h}`, "json") : null)));
  const blocks = {};
  await Promise.all([...new Set(top.map((l) => l.blockNumber))].slice(0, 40).map(async (n) => (blocks[n] = Number((await c.getBlock({ blockNumber: n })).timestamp))));
  const tips = top.map((l) => {
    const p = labels[l.args.xUserIdHash];
    return {
      id: l.args.id, to: p ? { handle: p.handle, name: p.name, avatar: p.avatar } : null, payer: l.args.payer,
      amount: l.args.amount + l.args.fee, at: blocks[l.blockNumber] || null, tx: l.transactionHash,
      status: claimedIds.has(l.args.id.toString()) ? "claimed" : "waiting",
    };
  });
  if (env.KV && !(await env.KV.get("refund-lock"))) {
    await env.KV.put("refund-lock", "1", { expirationTtl: 3600 });
    ctx.waitUntil(refundExpired(env).catch(() => {}));
  }
  const res = json({ live: true, count: tipped.length, totalVolume, totalClaimed, tips }, 200, "public, max-age=8");
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

async function openTips(env, hash, marginSec = 120) {
  const c = pub(env);
  const ids = [...new Set((await logs(env, TIPPED, { xUserIdHash: hash })).map((l) => l.args.id))];
  if (!ids.length) return [];
  const tips = await c.readContract({ address: env.ESCROW, abi: ABI, functionName: "getTips", args: [ids] });
  const now = Math.floor(Date.now() / 1000);
  return ids.map((id, i) => ({ id, ...tips[i] })).filter((t) => t.status === 1 && Number(t.expiry) > now + marginSec);
}

// ------------------------------------------------------------------ Privy (JWKS, no app secret needed)
let jwks;
async function verifyX(env, accessToken, idToken) {
  const appId = env.PRIVY_APP_ID;
  if (!appId) throw Object.assign(new Error("claims are not configured"), { code: 503 });
  if (!accessToken || !idToken) throw Object.assign(new Error("sign in with X again"), { code: 401 });
  jwks ??= createRemoteJWKSet(new URL(`https://auth.privy.io/api/v1/apps/${appId}/jwks.json`));
  const opts = { issuer: "privy.io", audience: appId, algorithms: ["ES256"] };
  let sub, claims;
  try {
    sub = String((await jwtVerify(accessToken, jwks, opts)).payload.sub);
    claims = (await jwtVerify(idToken, jwks, opts)).payload;
  } catch {
    throw Object.assign(new Error("session expired, sign in again"), { code: 401 });
  }
  if (!sub || claims.sub !== sub) throw Object.assign(new Error("session mismatch"), { code: 401 });
  const raw = claims.linked_accounts;
  const accounts = typeof raw === "string" ? JSON.parse(raw) : raw || [];
  const x = accounts.find((a) => a.type === "twitter_oauth");
  if (!x?.subject || !/^\d{1,20}$/.test(x.subject)) throw Object.assign(new Error("no X account linked"), { code: 403 });
  return { xId: x.subject, handle: x.username || null };
}

async function claim(env, body) {
  if (!env.ESCROW || !env.ATTESTOR_PRIVATE_KEY || !env.RELAYER_PRIVATE_KEY) return json({ error: "claims open at launch" }, 503);
  let who;
  try { who = await verifyX(env, body.accessToken, body.idToken); } catch (e) { return json({ error: e.message }, e.code || 401); }
  if (!isAddress(body.to || "")) return json({ error: "enter a valid Elysium address" }, 400);
  const to = getAddress(body.to);
  if (to.toLowerCase() === env.ESCROW.toLowerCase()) return json({ error: "bad destination" }, 400);
  const hash = hashXUserId(who.xId);
  if (body.dryRun) {
    const open = await openTips(env, hash, 0);
    return json({ handle: who.handle, open: open.length, amount: open.reduce((s, t) => s + t.amount, 0n) });
  }
  const open = (await openTips(env, hash)).slice(0, 100);
  if (!open.length) return json({ handle: who.handle, claimed: 0n, tx: null });
  const c = pub(env);
  const att = privateKeyToAccount(env.ATTESTOR_PRIVATE_KEY);
  const nonce = await c.readContract({ address: env.ESCROW, abi: ABI, functionName: "nonces", args: [hash] });
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
  const signature = await att.signTypedData({
    domain: { name: "PING", version: "1", chainId: 99901, verifyingContract: env.ESCROW },
    types: { Claim: [{ name: "xUserIdHash", type: "bytes32" }, { name: "to", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
    primaryType: "Claim", message: { xUserIdHash: hash, to, nonce, deadline },
  });
  const relayer = createWalletClient({ account: privateKeyToAccount(env.RELAYER_PRIVATE_KEY), chain: elysium, transport: http(env.RPC_URL || elysium.rpcUrls.default.http[0]) });
  try {
    const tx = await relayer.writeContract({ address: env.ESCROW, abi: ABI, functionName: "claim", args: [hash, to, open.map((t) => t.id), deadline, signature] });
    await c.waitForTransactionReceipt({ hash: tx, timeout: 30000 }).catch(() => {});
    return json({ handle: who.handle, claimed: open.reduce((s, t) => s + t.amount, 0n), count: open.length, tx });
  } catch (e) {
    return json({ error: "relay failed, try again in a minute" }, 502);
  }
}

// ------------------------------------------------------------------ refund keeper
async function refundExpired(env) {
  if (!env.ESCROW || !env.RELAYER_PRIVATE_KEY) return;
  const c = pub(env);
  const ids = [...new Set((await logs(env, TIPPED)).map((l) => l.args.id))];
  const now = Math.floor(Date.now() / 1000);
  const due = [];
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const tips = await c.readContract({ address: env.ESCROW, abi: ABI, functionName: "getTips", args: [part] });
    tips.forEach((t, k) => t.status === 1 && Number(t.expiry) < now - 60 && due.push(part[k]));
  }
  const relayer = createWalletClient({ account: privateKeyToAccount(env.RELAYER_PRIVATE_KEY), chain: elysium, transport: http(env.RPC_URL || elysium.rpcUrls.default.http[0]) });
  for (const id of due.slice(0, 20)) {
    try { await relayer.writeContract({ address: env.ESCROW, abi: ABI, functionName: "refund", args: [[id]] }); } catch {}
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/api/config")
        return json({ escrow: env.ESCROW || "", chainId: 99901, privyAppId: env.PRIVY_APP_ID || "", rpc: elysium.rpcUrls.default.http[0] }, 200, "public, max-age=60");
      if (url.pathname === "/api/resolve") return json(await resolve(env, url.searchParams.get("q")), 200, "public, max-age=300");
      if (url.pathname === "/api/feed") return await feed(env, ctx);
      if (url.pathname === "/api/waiting") {
        const p = await resolve(env, url.searchParams.get("q"));
        if (!env.ESCROW) return json({ ...p, pending: "0", count: 0 });
        const open = await openTips(env, p.hash, 0);
        return json({ ...p, pending: open.reduce((s, t) => s + t.amount, 0n), count: open.length }, 200, "public, max-age=10");
      }
      if (url.pathname === "/api/claim" && req.method === "POST") return await claim(env, await req.json());
      if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
      // /@handle → the app shell
      if (/^\/@[A-Za-z0-9_]{1,15}\/?$/.test(url.pathname) || url.pathname === "/claim")
        return env.ASSETS.fetch(new Request(new URL("/", url), req));
      return env.ASSETS.fetch(req);
    } catch (e) {
      return json({ error: e.message || "error" }, e.code || 502);
    }
  },
  async scheduled(_e, env, ctx) {
    ctx.waitUntil(refundExpired(env));
  },
};
