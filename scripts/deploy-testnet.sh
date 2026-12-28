#!/usr/bin/env bash
# Builds the contracts, deploys them to testnet and writes the addresses to
# deployments/testnet.json. Keys are created in .keys, which git ignores.
set -euo pipefail
cd "$(dirname "$0")/.."

WASM=target/wasm32v1-none/release
BLEND_POOL=CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF
BLEND_USDC=CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU
BLEND_USDC_ASSET=USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56
FEE_BPS=500
# Demo yield: 4% a year, sped up 300 times (one second counts as five minutes).
DEMO_RATE_PPB=380
DEMO_MAX_YIELD=10000000000     # 1,000 tokens per vault
DEMO_RESERVE=100000000000000   # 10,000,000 tokens

s() { stellar --config-dir .keys "$@"; }
deploy() { # wasm, constructor args...
  local wasm=$1; shift
  s contract deploy --wasm "$WASM/$wasm.wasm" --source deployer --network testnet --inclusion-fee 5000000 -- "$@"
}
invoke() { # contract, function, args...
  local id=$1; shift
  s contract invoke --id "$id" --source deployer --network testnet --inclusion-fee 5000000 -- "$@" >/dev/null
}
upload() { s contract upload --wasm "$1" --source deployer --network testnet --inclusion-fee 5000000; }

stellar contract build
s keys address deployer >/dev/null 2>&1 || s keys generate deployer --network testnet --fund
DEPLOYER=$(s keys address deployer)

VAULT_WASM=$(upload "$WASM/vault.wasm")
CHANNEL_WASM=$(upload vendor/channel.wasm)
FACTORY=$(deploy vault_factory --settings "{\"vault_wasm\":\"$VAULT_WASM\",\"channel_wasm\":\"$CHANNEL_WASM\",\"platform\":\"$DEPLOYER\",\"fee_bps\":$FEE_BPS}")
# Without this trustline the platform cannot receive its share of the yield.
s tx new change-trust --line "$BLEND_USDC_ASSET" --source deployer --network testnet --inclusion-fee 5000000 >/dev/null
BLEND_STRATEGY=$(deploy blend_strategy --token "$BLEND_USDC" --pool "$BLEND_POOL")

ASSET="tUSDC:$DEPLOYER"
TOKEN=$(s contract id asset --asset "$ASSET" --network testnet)
s contract asset deploy --asset "$ASSET" --source deployer --network testnet --inclusion-fee 5000000 >/dev/null 2>&1 || true
SIM_STRATEGY=$(deploy sim_strategy --token "$TOKEN" --rate_ppb_per_second $DEMO_RATE_PPB --max_yield $DEMO_MAX_YIELD)
# The issuer's own transfers mint new tokens.
invoke "$SIM_STRATEGY" fund --from deployer --amount $DEMO_RESERVE
FAUCET=$(deploy demo_faucet --token "$TOKEN")
invoke "$TOKEN" set_admin --new_admin "$FAUCET"

cat > deployments/testnet.json <<JSON
{
  "network": "testnet",
  "factory": "$FACTORY",
  "platform": "$DEPLOYER",
  "vaultWasmHash": "$VAULT_WASM",
  "channelWasmHash": "$CHANNEL_WASM",
  "blend": { "strategy": "$BLEND_STRATEGY", "token": "$BLEND_USDC", "asset": "$BLEND_USDC_ASSET", "pool": "$BLEND_POOL" },
  "demo": { "strategy": "$SIM_STRATEGY", "token": "$TOKEN", "asset": "$ASSET", "faucet": "$FAUCET" }
}
JSON
cat deployments/testnet.json
