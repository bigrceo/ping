const $ = (id) => document.getElementById(id);
const cfg = await fetch("/api/config").then((r) => r.json()).catch(() => ({ escrow: "" }));
const CHAIN = "0x" + (99901).toString(16);
const DEPOSIT = "0xb214faa5"; // deposit(bytes32)
const fmt = (wei, d = 3) => (Number(BigInt(wei || 0)) / 1e18).toLocaleString("en-US", { maximumFractionDigits: d });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ago = (t) => { if (!t) return ""; const s = Date.now() / 1000 - t; return s < 60 ? "now" : s < 3600 ? `${s / 60 | 0}m` : s < 86400 ? `${s / 3600 | 0}h` : `${s / 86400 | 0}d`; };

// ---------------------------------------------------------------- send
let target = null, account = null;
const go = $("go"), note = $("sendNote");
const setGo = () => {
  if (!cfg.escrow) { go.disabled = true; go.textContent = "Escrow not deployed yet"; return; }
  if (!target) { go.disabled = true; go.textContent = "Find an account first"; return; }
  go.disabled = false;
  go.textContent = account ? `Send ${$("amt").value || 0} HYPE to @${target.handle}` : "Connect wallet & send";
};
let t0;
async function lookup(q, outWho, onDone) {
  q = q.trim();
  if (!q) { onDone(null); return; }
  outWho && (outWho.innerHTML = '<span class="skel" style="width:60%"></span>');
  try {
    const r = await fetch("/api/resolve?q=" + encodeURIComponent(q));
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    onDone(j);
  } catch (e) {
    outWho && (outWho.innerHTML = `<span>${esc(e.message === "invalid" ? "Type a handle like @name" : "No X account found")}</span>`);
    onDone(null, true);
  }
}
$("q").addEventListener("input", () => {
  clearTimeout(t0); target = null; setGo();
  t0 = setTimeout(() => lookup($("q").value, $("who"), (p, err) => {
    target = p; setGo();
    if (p) $("who").innerHTML = `${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : ""}<div><b>${esc(p.name)}</b><span>@${esc(p.handle)} · X id ${esc(p.id)}</span></div>`;
    else if (!err) $("who").innerHTML = "<span>Who gets it shows here.</span>";
  }), 350);
});
$("amts").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  for (const x of $("amts").children) x.classList.toggle("on", x === b);
  $("amt").value = b.dataset.v; setGo();
});
$("amt").addEventListener("input", () => { for (const x of $("amts").children) x.classList.toggle("on", x.dataset.v === $("amt").value); setGo(); });

async function connect() {
  const eth = window.ethereum;
  if (!eth) { note.innerHTML = 'No wallet found. Install <a href="https://rabby.io" target="_blank" rel="noopener">Rabby</a> or MetaMask, or open this page in your wallet app.'; return null; }
  [account] = await eth.request({ method: "eth_requestAccounts" });
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN }] }); }
  catch (e) {
    await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: CHAIN, chainName: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: ["https://rpc.elysium.kinetiq.xyz"], blockExplorerUrls: ["https://explorer.elysium.kinetiq.xyz"] }] });
  }
  $("connect").textContent = account.slice(0, 6) + "…" + account.slice(-4);
  setGo();
  return account;
}
$("connect").addEventListener("click", () => connect().catch((e) => (note.textContent = e.message)));

$("sendForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!target || !cfg.escrow) return;
  try {
    if (!account && !(await connect())) return;
    const amt = Number($("amt").value);
    if (!(amt > 0)) throw new Error("Enter an amount");
    const value = "0x" + (BigInt(Math.round(amt * 1e6)) * 10n ** 12n).toString(16);
    go.disabled = true; go.textContent = "Confirm in your wallet…";
    const tx = await window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: account, to: cfg.escrow, value, data: DEPOSIT + target.hash.slice(2) }] });
    const share = `https://x.com/intent/post?text=${encodeURIComponent(`@${target.handle} I just sent you ${amt} $HYPE. Claim it with your X: ${location.origin}/@${target.handle}`)}`;
    note.innerHTML = `Sent. <a href="https://explorer.elysium.kinetiq.xyz/tx/${tx}" target="_blank" rel="noopener">View tx ↗</a> · <a href="${share}" target="_blank" rel="noopener">Tell them on X ↗</a>`;
    setTimeout(loadFeed, 4000);
  } catch (err) {
    note.textContent = err?.code === 4001 ? "Cancelled." : (err?.message || "Failed").slice(0, 140);
  }
  setGo();
});

// /@handle deep link
const deep = location.pathname.match(/^\/@([A-Za-z0-9_]{1,15})/);
if (deep) { $("q").value = "@" + deep[1]; $("q").dispatchEvent(new Event("input")); $("wq").value = "@" + deep[1]; $("wq").dispatchEvent(new Event("input")); }
setGo();

// ---------------------------------------------------------------- live feed
const seen = new Set();
async function loadFeed() {
  try {
    const j = await fetch("/api/feed").then((r) => r.json());
    if (!j.live) {
      $("sCount").textContent = "0"; $("sVol").textContent = "0"; $("sClaim").textContent = "0";
      $("feed").innerHTML = '<li class="empty" style="display:block">The escrow is not deployed yet. Tips show here the second they land.</li>';
      return;
    }
    $("sCount").textContent = j.count; $("sVol").textContent = fmt(j.totalVolume, 2); $("sClaim").textContent = fmt(j.totalClaimed, 2);
    if (!j.tips.length) { $("feed").innerHTML = '<li class="empty" style="display:block">No tips yet. Be the first.</li>'; return; }
    const first = !seen.size;
    $("feed").innerHTML = j.tips.map((t) => {
      const fresh = !first && !seen.has(t.id); seen.add(t.id);
      const who = t.to ? `@${esc(t.to.handle)}` : "an X account";
      return `<li class="${fresh ? "new" : ""}">${t.to?.avatar ? `<img src="${esc(t.to.avatar)}" alt="" loading="lazy">` : '<span class="ph"></span>'}<span class="h">${t.to ? `<a href="/@${esc(t.to.handle)}">${who}</a>` : who}<small>from ${esc(t.payer.slice(0, 6))}…${esc(t.payer.slice(-4))} · ${ago(t.at)}</small></span><a class="a" href="https://explorer.elysium.kinetiq.xyz/tx/${esc(t.tx)}" target="_blank" rel="noopener">${fmt(t.amount)} HYPE</a><span class="s ${t.status === "claimed" ? "c" : ""}">${t.status === "claimed" ? "Claimed" : "Waiting"}</span></li>`;
    }).join("");
  } catch {
    $("feed").innerHTML = '<li class="empty" style="display:block">Elysium RPC unreachable, retrying…</li>';
  }
}
loadFeed(); setInterval(loadFeed, 10000);

// ---------------------------------------------------------------- waiting check
let t1;
$("wq").addEventListener("input", () => {
  clearTimeout(t1);
  t1 = setTimeout(async () => {
    const q = $("wq").value.trim(); if (!q) { $("wAmt").textContent = "—"; return; }
    $("wAmt").innerHTML = '<span class="skel" style="width:50%"></span>';
    try {
      const j = await fetch("/api/waiting?q=" + encodeURIComponent(q)).then((r) => r.json());
      if (j.error) throw 0;
      $("wAmt").textContent = fmt(j.pending) + " HYPE";
      $("wNote").textContent = `${j.count} open tip${j.count === 1 ? "" : "s"} for @${j.handle}.`;
    } catch { $("wAmt").textContent = "—"; $("wNote").textContent = "No X account found."; }
  }, 400);
});

// ---------------------------------------------------------------- claim (Privy, loaded on demand)
let claimLoaded = false;
async function loadClaim() {
  if (claimLoaded || !cfg.privyAppId) return;
  claimLoaded = true;
  const m = await import("/claim.js");
  m.mount($("claimMount"), cfg.privyAppId);
}
$("claimStart").addEventListener("click", () => { if (!cfg.privyAppId) { $("claimStart").textContent = "Escrow not deployed yet"; return; } loadClaim(); });
if (location.pathname === "/claim") loadClaim();

// trust strip: contract (explorer), code, CA — one click each
{ const ex = "https://explorer.elysium.kinetiq.xyz/address/";
  if (cfg.escrow) { const a = $("tContract"); a.textContent = cfg.escrow.slice(0, 6) + "…" + cfg.escrow.slice(-4) + " ↗"; a.href = ex + cfg.escrow; a.target = "_blank"; }
  $("tCode").href = window.BRAND.github;
  if (window.BRAND.ca) { const a = $("tCa"); a.textContent = window.BRAND.ca.slice(0, 6) + "…" + window.BRAND.ca.slice(-4) + " ↗"; a.href = ex + window.BRAND.ca; a.target = "_blank"; } }
