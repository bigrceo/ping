// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {TipEscrow} from "../src/TipEscrow.sol";

/// forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast --private-key $PK
/// Env: OWNER, FEE_RECIPIENT, ATTESTOR, MAX_TIP (wei, default 100 HYPE). Elysium (99901) needs I_KNOW_THIS_IS_MAINNET=true.
contract Deploy is Script {
    function run() external returns (TipEscrow esc) {
        address owner = vm.envAddress("OWNER");
        address feeRecipient = vm.envAddress("FEE_RECIPIENT");
        address attestor = vm.envAddress("ATTESTOR");
        uint256 maxTip = vm.envOr("MAX_TIP", uint256(100 ether));
        if (block.chainid == 99901) require(vm.envOr("I_KNOW_THIS_IS_MAINNET", false), "set I_KNOW_THIS_IS_MAINNET=true");
        vm.startBroadcast();
        esc = new TipEscrow(owner, feeRecipient, attestor, maxTip);
        vm.stopBroadcast();
        string memory json = "deploy";
        vm.serializeAddress(json, "escrow", address(esc));
        vm.serializeUint(json, "block", block.number);
        string memory out = vm.serializeUint(json, "chainId", block.chainid);
        vm.writeJson(out, string.concat("deployments/", vm.toString(block.chainid), ".json"));
        console2.log("TipEscrow", address(esc));
    }
}
