/* Single brand config. Change name, ticker, colour, links and CA here only. */
window.BRAND={
  name:'PING',
  ticker:'PING',
  tagline:'Pay anyone on X in HYPE, on Elysium. Non-custodial escrow, settled on-chain.',
  accent:'#5CE1FF',
  x:'https://x.com/pingonx',
  github:'https://github.com/bigrceo/ping',
  ca:'', /* set by scripts/set-ca.sh */
  chain:'elysium'
};
window.BRAND.logo='<svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="square"><path d="M6 26a20 20 0 0 1 20-20"/><path d="M6 26a12 12 0 0 1 12-12"/></g><rect x="4" y="22" width="6" height="6" fill="currentColor"/></svg>';
(()=>{const b=window.BRAND,d=document;
const XI='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.9 1.2h3.7l-8 9.2L24 22.8h-7.4l-5.8-7.6-6.6 7.6H.5l8.6-9.8L0 1.2h7.6l5.2 6.9zm-1.3 19.5h2L6.5 3.2H4.3z"/></svg>';
const GI='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3"/></svg>';
const social=()=>(b.x?`<a href="${b.x}" target="_blank" rel="noopener" aria-label="${b.name} on X">${XI}</a>`:'')+(b.github?`<a href="${b.github}" target="_blank" rel="noopener" aria-label="${b.name} on GitHub">${GI}</a>`:'');
d.documentElement.style.setProperty('--signal',b.accent);
const apply=()=>{
for(const el of d.querySelectorAll('.brand'))if(!el.querySelector('.logo'))el.insertAdjacentHTML('afterbegin',b.logo);
for(const el of d.querySelectorAll('[data-social]'))el.innerHTML=social();
for(const el of d.querySelectorAll('[data-site]'))el.innerHTML=`<div class="f-brand"><p>${b.tagline}</p></div><div><h4>Product</h4><nav><a href="#send">Send</a><a href="#live">Live tips</a><a href="#claim">Claim</a><a href="#faq">FAQ</a></nav></div><div><h4>Verify</h4><nav><a href="${b.github}" target="_blank" rel="noopener">GitHub</a><a href="${b.x}" target="_blank" rel="noopener">X</a></nav><div class="f-social">${social()}</div></div><p class="f-small">Elysium · chain 99901 · native HYPE · CA: ${b.ca?`<a href="https://explorer.elysium.kinetiq.xyz/address/${b.ca}" target="_blank" rel="noopener">${b.ca}</a>`:'coming soon'}</p>`;};
d.readyState==='loading'?d.addEventListener('DOMContentLoaded',apply):apply();})();
