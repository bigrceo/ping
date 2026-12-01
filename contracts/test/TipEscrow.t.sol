// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {TipEscrow} from "../src/TipEscrow.sol";

/// Re-enters refund when it receives HYPE.
contract Reenter {
    TipEscrow public esc;
    bool public blocked;
    constructor(TipEscrow e) { esc = e; }
    function tip(bytes32 h) external payable { esc.deposit{value: msg.value}(h); }
    receive() external payable {
        uint256[] memory ids = new uint256[](1);
        ids[0] = 2;
        try esc.refund(ids) {} catch { blocked = true; }
    }
}

contract NoReceive {}

contract TipEscrowTest is Test {
    TipEscrow esc;
    address owner = makeAddr("owner");
    address fees = makeAddr("fees");
    address payer = makeAddr("payer");
    address payer2 = makeAddr("payer2");
    address alice = makeAddr("aliceWallet");
    uint256 attKey = 0xA77E57;
    address att;
    bytes32 H = keccak256(abi.encode(uint64(44196397)));
    bytes32 H2 = keccak256(abi.encode(uint64(783214)));

    function setUp() public {
        att = vm.addr(attKey);
        esc = new TipEscrow(owner, fees, att, 100 ether);
        vm.deal(payer, 1000 ether);
        vm.deal(payer2, 1000 ether);
    }

    function _tip(address p, bytes32 h, uint256 a) internal returns (uint256) {
        vm.prank(p);
        return esc.deposit{value: a}(h);
    }

    function _sig(uint256 key, bytes32 h, address to, uint256 nonce, uint256 deadline) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, esc.claimDigest(h, to, nonce, deadline));
        return abi.encodePacked(r, s, v);
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory x) { x = new uint256[](1); x[0] = a; }
    function _ids(uint256 a, uint256 b) internal pure returns (uint256[] memory x) { x = new uint256[](2); x[0] = a; x[1] = b; }

    function test_deposit_takes_2pct_fee() public {
        uint256 id = _tip(payer, H, 10 ether);
        assertEq(id, 1);
        assertEq(fees.balance, 0.2 ether);
        assertEq(address(esc).balance, 9.8 ether);
        assertEq(esc.pending(H), 9.8 ether);
        TipEscrow.Tip memory t = esc.getTip(1);
        assertEq(t.payer, payer);
        assertEq(t.amount, 9.8 ether);
        assertEq(uint8(t.status), 1);
        assertEq(esc.totalVolume(), 10 ether);
    }

    function test_deposit_guards() public {
        vm.prank(payer);
        vm.expectRevert(TipEscrow.AmountZero.selector);
        esc.deposit(H);
        vm.prank(payer);
        vm.expectRevert(TipEscrow.ZeroId.selector);
        esc.deposit{value: 1 ether}(bytes32(0));
        vm.prank(payer);
        vm.expectRevert(TipEscrow.AboveMaxTip.selector);
        esc.deposit{value: 101 ether}(H);
    }

    function test_claim_pays_to() public {
        _tip(payer, H, 10 ether);
        _tip(payer2, H, 5 ether);
        uint256 dl = block.timestamp + 900;
        uint256 total = esc.claim(H, alice, _ids(1, 2), dl, _sig(attKey, H, alice, 0, dl));
        assertEq(total, 14.7 ether);
        assertEq(alice.balance, 14.7 ether);
        assertEq(esc.pending(H), 0);
        assertEq(esc.nonces(H), 1);
        assertEq(address(esc).balance, 0);
    }

    function test_claim_replay_and_bad_sig() public {
        _tip(payer, H, 10 ether);
        _tip(payer, H, 10 ether);
        uint256 dl = block.timestamp + 900;
        bytes memory sig = _sig(attKey, H, alice, 0, dl);
        esc.claim(H, alice, _ids(1), dl, sig);
        vm.expectRevert(TipEscrow.BadSignature.selector);
        esc.claim(H, alice, _ids(2), dl, sig);
        bytes memory sg1 = _sig(0xBAD, H, alice, 1, dl);
        vm.expectRevert(TipEscrow.BadSignature.selector);
        esc.claim(H, alice, _ids(2), dl, sg1);
        // signature for alice cannot redirect funds
        bytes memory sg2 = _sig(attKey, H, alice, 1, dl);
        vm.expectRevert(TipEscrow.BadSignature.selector);
        esc.claim(H, payer, _ids(2), dl, sg2);
    }

    function test_claim_wrong_recipient_and_deadline() public {
        _tip(payer, H2, 10 ether);
        uint256 dl = block.timestamp + 900;
        bytes memory sg3 = _sig(attKey, H, alice, 0, dl);
        vm.expectRevert(TipEscrow.WrongRecipient.selector);
        esc.claim(H, alice, _ids(1), dl, sg3);
        vm.warp(dl + 1);
        bytes memory sg4 = _sig(attKey, H2, alice, 0, dl);
        vm.expectRevert(TipEscrow.DeadlinePassed.selector);
        esc.claim(H2, alice, _ids(1), dl, sg4);
    }

    function test_claim_after_expiry_reverts_and_refund_works() public {
        _tip(payer, H, 10 ether);
        uint256 before = payer.balance;
        vm.expectRevert(TipEscrow.NotExpired.selector);
        esc.refund(_ids(1));
        vm.warp(block.timestamp + 30 days);
        uint256 dl = block.timestamp + 900;
        bytes memory sg5 = _sig(attKey, H, alice, 0, dl);
        vm.expectRevert(TipEscrow.Expired.selector);
        esc.claim(H, alice, _ids(1), dl, sg5);
        esc.refund(_ids(1));
        assertEq(payer.balance, before + 9.8 ether);
        assertEq(esc.pending(H), 0);
        vm.expectRevert(TipEscrow.NotOpen.selector);
        esc.refund(_ids(1));
    }

    function test_pause_blocks_deposit_claim_not_refund() public {
        _tip(payer, H, 10 ether);
        vm.prank(owner);
        esc.pause();
        vm.prank(payer);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        esc.deposit{value: 1 ether}(H);
        uint256 dl = block.timestamp + 900;
        bytes memory sig = _sig(attKey, H, alice, 0, dl);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        esc.claim(H, alice, _ids(1), dl, sig);
        vm.warp(block.timestamp + 30 days);
        esc.refund(_ids(1));
        assertEq(address(esc).balance, 0);
    }

    function test_attestor_rotation_delay() public {
        address n = makeAddr("newAtt");
        vm.prank(owner);
        esc.proposeAttestor(n);
        vm.prank(owner);
        vm.expectRevert(TipEscrow.TooEarly.selector);
        esc.activateAttestor();
        vm.warp(block.timestamp + 48 hours);
        vm.prank(owner);
        esc.activateAttestor();
        assertEq(esc.attestor(), n);
    }

    function test_only_owner() public {
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, payer));
        esc.setFeeRecipient(payer);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, payer));
        esc.pause();
    }

    function test_reentrancy_blocked() public {
        Reenter r = new Reenter(esc);
        vm.deal(address(r), 0);
        r.tip{value: 10 ether}(H);
        _tip(payer, H, 10 ether);
        vm.warp(block.timestamp + 30 days);
        esc.refund(_ids(1));
        assertTrue(r.blocked());
        assertEq(uint8(esc.getTip(2).status), 1);
    }

    function test_refund_to_non_receiver_reverts_without_blocking_others() public {
        NoReceive nr = new NoReceive();
        vm.deal(address(nr), 10 ether);
        vm.prank(address(nr));
        esc.deposit{value: 10 ether}(H);
        _tip(payer, H, 10 ether);
        vm.warp(block.timestamp + 30 days);
        vm.expectRevert(TipEscrow.TransferFailed.selector);
        esc.refund(_ids(1));
        esc.refund(_ids(2));
        assertEq(uint8(esc.getTip(2).status), 3);
    }

    function test_constructor_zero() public {
        vm.expectRevert(TipEscrow.ZeroAddress.selector);
        new TipEscrow(owner, address(0), att, 1);
        vm.expectRevert(TipEscrow.ZeroAddress.selector);
        new TipEscrow(owner, fees, address(0), 1);
    }

    function testFuzz_fee_math(uint96 a) public {
        vm.assume(a > 0 && a <= 100 ether);
        _tip(payer, H, a);
        assertEq(fees.balance + address(esc).balance, a);
        assertEq(esc.pending(H), address(esc).balance);
    }
}
