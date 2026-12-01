#!/bin/bash
# Deploy the PING escrow on Elysium (needs the user's go + HYPE on DEPLOYER_ADDRESS), wire the worker, push secrets.
#   scripts/deploy-escrow.sh 0x<owner+fee address>
set -e; cd "$(dirname "$0")/.."; source .env
OWNER="$1"; [[ "$OWNER" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "usage: $0 0x<owner+fee address>"; exit 1; }
cd contracts
OWNER=$OWNER FEE_RECIPIENT=$OWNER ATTESTOR=$ATTESTOR_ADDRESS I_KNOW_THIS_IS_MAINNET=true \
  forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast --private-key $DEPLOYER_PRIVATE_KEY
ESC=$(python3 -c "import json;print(json.load(open('deployments/99901.json'))['escrow'])")
BLK=$(python3 -c "import json;print(json.load(open('deployments/99901.json'))['block'])")
cd ..
sed -i '' -e "s/\"ESCROW\": \"[^\"]*\"/\"ESCROW\": \"$ESC\"/" -e "s/\"DEPLOY_BLOCK\": \"[^\"]*\"/\"DEPLOY_BLOCK\": \"$BLK\"/" wrangler.jsonc
echo "$ATTESTOR_PRIVATE_KEY" | npx wrangler secret put ATTESTOR_PRIVATE_KEY
echo "$RELAYER_PRIVATE_KEY" | npx wrangler secret put RELAYER_PRIVATE_KEY
npm run deploy
git add wrangler.jsonc contracts/deployments && git commit -qm "Escrow live on Elysium: $ESC" && echo "escrow $ESC"
