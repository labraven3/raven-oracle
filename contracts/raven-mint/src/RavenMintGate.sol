// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Reference admission gate, not a complete NFT contract.
/// Every protected mint path must call _consumeRavenAllocation before external
/// interactions. The integrating NFT must separately enforce price and supply.
/// Deploy the final contract before building the address-bound Merkle manifest.
abstract contract RavenMintGate {
    error Unauthorized();
    error InvalidConfiguration();
    error RootAlreadySet();
    error RootNotSet();
    error OutsideMintWindow();
    error AlreadyClaimed();
    error InvalidProof();

    address public immutable ravenRootAuthority;
    uint64 public immutable ravenGtdStart;
    uint64 public immutable ravenFcfsStart;
    uint64 public immutable ravenEnd;
    bytes32 public ravenRoot;
    mapping(address => bool) public ravenClaimed;

    event RavenRootPinned(bytes32 indexed root);
    event RavenAllocationConsumed(address indexed wallet, uint8 tier);

    constructor(address authority, uint64 gtdStart, uint64 fcfsStart, uint64 end) {
        if (authority == address(0) || gtdStart <= block.timestamp || gtdStart >= fcfsStart || fcfsStart >= end) {
            revert InvalidConfiguration();
        }
        ravenRootAuthority = authority;
        ravenGtdStart = gtdStart;
        ravenFcfsStart = fcfsStart;
        ravenEnd = end;
    }

    function pinRavenRoot(bytes32 root) external {
        if (msg.sender != ravenRootAuthority) revert Unauthorized();
        if (ravenRoot != bytes32(0)) revert RootAlreadySet();
        if (root == bytes32(0) || block.timestamp >= ravenGtdStart) revert InvalidConfiguration();
        ravenRoot = root;
        emit RavenRootPinned(root);
    }

    function ravenLeaf(address wallet, uint8 tier) public view returns (bytes32) {
        return keccak256(abi.encodePacked(keccak256(abi.encode(block.chainid, address(this), wallet, tier))));
    }

    function _consumeRavenAllocation(uint8 tier, bytes32[] calldata proof) internal {
        bytes32 root = ravenRoot;
        if (root == bytes32(0)) revert RootNotSet();
        bool gtd = tier == 1 && block.timestamp >= ravenGtdStart && block.timestamp < ravenFcfsStart;
        bool fcfs = tier == 2 && block.timestamp >= ravenFcfsStart && block.timestamp < ravenEnd;
        if (!gtd && !fcfs) revert OutsideMintWindow();
        if (ravenClaimed[msg.sender]) revert AlreadyClaimed();
        bytes32 node = ravenLeaf(msg.sender, tier);
        for (uint256 i; i < proof.length; ++i) {
            bytes32 sibling = proof[i];
            node = node < sibling ? keccak256(abi.encodePacked(node, sibling)) : keccak256(abi.encodePacked(sibling, node));
        }
        if (node != root) revert InvalidProof();
        // Mark before the integrating contract performs any external interaction.
        ravenClaimed[msg.sender] = true;
        emit RavenAllocationConsumed(msg.sender, tier);
    }
}
