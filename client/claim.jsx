import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { PrivyProvider, usePrivy, useIdentityToken, useWallets } from "@privy-io/react-auth";

const elysium = {
  id: 99901, name: "Elysium", network: "elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] }, public: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
};
const fmt = (wei) => (Number(BigInt(wei || 0)) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 4 });

function Claim() {
  const { ready, authenticated, login, logout, user, getAccessToken } = usePrivy();
  const { identityToken } = useIdentityToken();
  const { wallets } = useWallets();
  const embedded = wallets.find((w) => w.walletClientType === "privy");
  const [to, setTo] = useState("");
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const handle = user?.twitter?.username;

  useEffect(() => { if (embedded && !to) setTo(embedded.address); }, [embedded]);
  useEffect(() => {
    if (!authenticated || !identityToken || !to) return;
    (async () => {
      const r = await fetch("/api/claim", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accessToken: await getAccessToken(), idToken: identityToken, to, dryRun: true }) });
      const j = await r.json();
      if (r.ok) setInfo(j); else setMsg(j.error);
    })();
  }, [authenticated, identityToken, to && to.length === 42]);

  if (!ready) return <p className="claim-note">Loading…</p>;
  if (!authenticated || !handle)
    return (
      <div className="claim-box">
        <p className="claim-note">Someone sent you HYPE? Sign in with the X account it was sent to. No wallet needed, one is made for you.</p>
        <button className="cta" onClick={() => login({ loginMethods: ["twitter"] })}>Sign in with X <span aria-hidden="true">↗</span></button>
      </div>
    );

  const claim = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/claim", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ accessToken: await getAccessToken(), idToken: identityToken, to }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg(j.tx ? `Claimed ${fmt(j.claimed)} HYPE. ` : "Nothing waiting right now.");
      if (j.tx) setInfo({ ...info, amount: "0", open: 0, tx: j.tx });
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  };

  return (
    <div className="claim-box">
      <div className="claim-head"><span>Signed in as <b>@{handle}</b></span><button className="link" onClick={logout}>Sign out</button></div>
      <div className="claim-amt num">{info ? fmt(info.amount) : "…"} <small>HYPE WAITING</small></div>
      <div className="field"><label>SEND TO (ELYSIUM ADDRESS)</label><input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x…" spellCheck="false" /></div>
      <p className="claim-note">{embedded && to === embedded.address ? "This is the wallet made for your X account. Paste your own address to send it elsewhere." : "Gas is on us."}</p>
      <button className="cta" disabled={busy || !info || info.amount === "0"} onClick={claim}>{busy ? "Claiming…" : "Claim"} <span aria-hidden="true">↗</span></button>
      {msg && <p className="claim-msg" role="status">{msg}{info?.tx && <a href={`https://explorer.elysium.kinetiq.xyz/tx/${info.tx}`} target="_blank" rel="noopener">View tx ↗</a>}</p>}
    </div>
  );
}

export function mount(el, appId) {
  createRoot(el).render(
    <PrivyProvider appId={appId} config={{
      loginMethods: ["twitter"], appearance: { theme: "dark", accentColor: getComputedStyle(document.documentElement).getPropertyValue("--signal").trim() || "#4DE8FF" },
      embeddedWallets: { ethereum: { createOnLogin: "users-without-wallets" } },
      defaultChain: elysium, supportedChains: [elysium],
    }}><Claim /></PrivyProvider>
  );
}
