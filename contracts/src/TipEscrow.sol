// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title TipEscrow (Elysium, native HYPE)
/// @notice Pay any X account. A tip is held here, keyed by the hash of the recipient's numeric X user id
/// (never the handle, which can change hands). The recipient signs in with X; our backend checks the id and
/// signs an EIP-712 attestation with the `attestor` key; anyone can then submit it and the tips go to the
/// `to` address the attestation names. Unclaimed after 30 days, anyone can send a tip back to its payer.
///
/// Trust model
/// - The owner cannot move escrowed funds: there is no sweep, no admin transfer, no upgrade.
/// - The owner can pause deposits and claims (refunds always work), change the fee recipient,
///   lower/raise the per-tip cap, and rotate the attestor through a 48h public delay.
/// - The attestor can claim any open tip to any address: that is the cost of mapping a web2 identity on chain.
///   Bounded by `maxTip`, the 30-day window, and rotation.
contract TipEscrow is EIP712, Ownable2Step, Pausable, ReentrancyGuard {
    enum Status {
        None,
        Open,
        Claimed,
        Refunded
    }

    struct Tip {
        bytes32 xUserIdHash;
        address payer;
        uint64 expiry;
        Status status;
        uint256 amount; // net of fee
    }

    bytes32 public constant CLAIM_TYPEHASH =
        keccak256("Claim(bytes32 xUserIdHash,address to,uint256 nonce,uint256 deadline)");
    uint16 public constant FEE_BPS = 200; // 2%, fixed
    uint64 public constant CLAIM_WINDOW = 30 days;
    uint64 public constant ATTESTOR_DELAY = 48 hours;
    uint256 public constant MAX_IDS = 100;

    address public feeRecipient;
    address public attestor;
    address public pendingAttestor;
    uint64 public pendingAttestorAt; // earliest activation time
    uint256 public maxTip; // gross cap per tip, in asset units

    mapping(uint256 id => Tip) internal _tips;
    uint256 public tipCount;
    mapping(bytes32 xUserIdHash => uint256) public nonces;
    mapping(bytes32 xUserIdHash => uint256) public pending; // open, net
    uint256 public totalVolume; // gross deposited
    uint256 public totalClaimed;
    uint256 public totalRefunded;

    event Tipped(
        uint256 indexed id, bytes32 indexed xUserIdHash, address indexed payer, uint256 amount, uint256 fee, uint64 expiry
    );
    event Claimed(uint256 indexed id, bytes32 indexed xUserIdHash, address indexed to, uint256 amount);
    event Refunded(uint256 indexed id, address indexed payer, uint256 amount);
    event AttestorProposed(address attestor, uint64 activatesAt);
    event AttestorSet(address attestor);
    event FeeRecipientSet(address feeRecipient);
    event MaxTipSet(uint256 maxTip);

    error ZeroAddress();
    error ZeroId();
    error AmountZero();
    error AboveMaxTip();
    error TooManyIds();
    error NotOpen();
    error WrongRecipient();
    error Expired();
    error NotExpired();
    error DeadlinePassed();
    error BadSignature();
    error NoPendingAttestor();
    error TransferFailed();
    error TooEarly();

    constructor(address owner_, address feeRecipient_, address attestor_, uint256 maxTip_)
        EIP712("PING", "1")
        Ownable(owner_)
    {
        if (feeRecipient_ == address(0) || attestor_ == address(0)) {
            revert ZeroAddress();
        }
        feeRecipient = feeRecipient_;
        attestor = attestor_;
        maxTip = maxTip_;
        emit FeeRecipientSet(feeRecipient_);
        emit AttestorSet(attestor_);
        emit MaxTipSet(maxTip_);
    }

    // ---------------------------------------------------------------- users

    /// @notice Tip `msg.value` HYPE (gross) to the X account whose id hashes to `xUserIdHash`.
    /// The 2% fee goes to `feeRecipient` now; the rest waits 30 days for a claim.
    function deposit(bytes32 xUserIdHash) external payable nonReentrant whenNotPaused returns (uint256 id) {
        if (xUserIdHash == bytes32(0)) revert ZeroId();
        uint256 received = msg.value;
        if (received == 0) revert AmountZero();
        if (received > maxTip) revert AboveMaxTip();

        uint256 fee = (received * FEE_BPS) / 10_000;
        uint256 net = received - fee;
        uint64 expiry = uint64(block.timestamp) + CLAIM_WINDOW;

        id = ++tipCount;
        _tips[id] = Tip({xUserIdHash: xUserIdHash, payer: msg.sender, expiry: expiry, status: Status.Open, amount: net});
        pending[xUserIdHash] += net;
        totalVolume += received;

        if (fee > 0) _send(feeRecipient, fee);
        emit Tipped(id, xUserIdHash, msg.sender, net, fee, expiry);
    }

    /// @notice Pay open tips `ids` of `xUserIdHash` to `to`. Anyone may submit; the attestor's signature is the
    /// only authority. Each signature works once (per-account nonce) and until `deadline`.
    function claim(bytes32 xUserIdHash, address to, uint256[] calldata ids, uint256 deadline, bytes calldata signature)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 total)
    {
        if (to == address(0)) revert ZeroAddress();
        if (ids.length > MAX_IDS) revert TooManyIds();
        if (block.timestamp > deadline) revert DeadlinePassed();

        uint256 nonce = nonces[xUserIdHash];
        (address signer, ECDSA.RecoverError err,) =
            ECDSA.tryRecover(claimDigest(xUserIdHash, to, nonce, deadline), signature);
        if (err != ECDSA.RecoverError.NoError || signer != attestor) revert BadSignature();
        nonces[xUserIdHash] = nonce + 1;

        for (uint256 i; i < ids.length; ++i) {
            Tip storage t = _tips[ids[i]];
            if (t.status != Status.Open) revert NotOpen();
            if (t.xUserIdHash != xUserIdHash) revert WrongRecipient();
            if (block.timestamp >= t.expiry) revert Expired();
            t.status = Status.Claimed;
            total += t.amount;
            emit Claimed(ids[i], xUserIdHash, to, t.amount);
        }
        pending[xUserIdHash] -= total;
        totalClaimed += total;
        if (total > 0) _send(to, total);
    }

    /// @notice Send expired, unclaimed tips back to their payers. Permissionless (our keeper calls it),
    /// works while paused, and funds can only ever go to each tip's own payer.
    function refund(uint256[] calldata ids) external nonReentrant {
        if (ids.length > MAX_IDS) revert TooManyIds();
        for (uint256 i; i < ids.length; ++i) {
            Tip storage t = _tips[ids[i]];
            if (t.status != Status.Open) revert NotOpen();
            if (block.timestamp < t.expiry) revert NotExpired();
            t.status = Status.Refunded;
            pending[t.xUserIdHash] -= t.amount;
            totalRefunded += t.amount;
            _send(t.payer, t.amount);
            emit Refunded(ids[i], t.payer, t.amount);
        }
    }

    function _send(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ---------------------------------------------------------------- views

    function claimDigest(bytes32 xUserIdHash, address to, uint256 nonce, uint256 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(CLAIM_TYPEHASH, xUserIdHash, to, nonce, deadline)));
    }

    /// @notice How the app derives the key from a numeric X id.
    function hashXUserId(uint64 xUserId) external pure returns (bytes32) {
        return keccak256(abi.encode(xUserId));
    }

    function getTip(uint256 id) external view returns (Tip memory) {
        return _tips[id];
    }

    function getTips(uint256[] calldata ids) external view returns (Tip[] memory out) {
        out = new Tip[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            out[i] = _tips[ids[i]];
        }
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------------------------------------------------------------- owner

    /// @notice Start a 48h public countdown to replace the attestor. Proposing again restarts it.
    function proposeAttestor(address a) external onlyOwner {
        if (a == address(0)) revert ZeroAddress();
        pendingAttestor = a;
        pendingAttestorAt = uint64(block.timestamp) + ATTESTOR_DELAY;
        emit AttestorProposed(a, pendingAttestorAt);
    }

    function activateAttestor() external onlyOwner {
        if (pendingAttestor == address(0)) revert NoPendingAttestor();
        if (block.timestamp < pendingAttestorAt) revert TooEarly();
        attestor = pendingAttestor;
        pendingAttestor = address(0);
        pendingAttestorAt = 0;
        emit AttestorSet(attestor);
    }

    function cancelAttestor() external onlyOwner {
        pendingAttestor = address(0);
        pendingAttestorAt = 0;
    }

    function setFeeRecipient(address r) external onlyOwner {
        if (r == address(0)) revert ZeroAddress();
        feeRecipient = r;
        emit FeeRecipientSet(r);
    }

    function setMaxTip(uint256 m) external onlyOwner {
        maxTip = m;
        emit MaxTipSet(m);
    }

    /// @notice Freezes deposits and claims (refunds keep working). If the attestor key leaks: pause, rotate,
    /// unpause after 48h. Worst case the funds simply flow back to payers at expiry.
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }
}
