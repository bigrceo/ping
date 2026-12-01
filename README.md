# PING — Pay anyone on X in HYPE (Elysium)

Port of TIP (~/tip) to Elysium (chain 99901), native HYPE.

- `contracts/` — TipEscrow (native HYPE): deposit keyed by keccak(abi.encode(uint64 X id)), 2% fee, claim with an attestor EIP-712 signature (domain "PING"/"1"), permissionless refund to the payer after 30 days, pause (refunds always work), 48h attestor rotation, maxTip 100 HYPE. `forge test` → 13 tests.
- `src/worker.js` — Cloudflare Worker: /api/resolve (fxtwitter → vxtwitter, KV cache), /api/feed (Tipped/Claimed logs, topic-filtered), /api/waiting, /api/claim (Privy access + identity token verified via JWKS → numeric X id → attestor signs → relayer submits, gas on us). Refund keeper runs at most hourly off feed traffic (account cron quota is full).
- `public/` — static site (COREHUD desk UX). Payers send with any injected wallet; `client/claim.jsx` → `public/claim.js` (Privy, loaded only when claiming).
- Keys in `.env` (gitignored): deployer 0xbB0622195FA70A196f0b817b0a87B181ecADCaEF, attestor 0x62BA3AC4Ef473CF1096ee14c4f919cD16E4660Fa, relayer 0x6449244EB7c96F6DEeB5155D1B6f6f8dad112894.
- `scripts/deploy-escrow.sh 0x<owner>` deploys + wires the worker; `scripts/set-ca.sh 0x…` puts the CA in the footer.

Tested on anvil (chain id 99901) through the worker: deposit → live feed → waiting balance → attestor-signed claim relayed → feed shows CLAIMED.
