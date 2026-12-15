// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;
import {RavenMintGate} from "../src/RavenMintGate.sol";

interface Vm {
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert(bytes4) external;
    function chainId(uint256) external;
}

contract GateHarness is RavenMintGate {
    constructor(address owner, uint64 gtd, uint64 fcfs, uint64 end) RavenMintGate(owner, gtd, fcfs, end) {}
    function claim(uint8 tier, bytes32[] calldata proof) external {
        _consumeRavenAllocation(tier, proof);
    }
}

contract RavenMintGateTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    GateHarness private gate;
    bytes32 private a;
    bytes32 private b;
    bytes32 private root;

    function setUp() public {
        vm.warp(1000);
        gate = new GateHarness(address(this), 1100, 1200, 1300);
        a = gate.ravenLeaf(ALICE, 1);
        b = gate.ravenLeaf(BOB, 2);
        root = a < b ? keccak256(abi.encodePacked(a,b)) : keccak256(abi.encodePacked(b,a));
    }

    function proofOf(bytes32 sibling) private pure returns (bytes32[] memory proof) {
        proof = new bytes32[](1);
        proof[0] = sibling;
    }

    function testRootAuthorityAndOneTimePin() public {
        vm.expectRevert(RavenMintGate.Unauthorized.selector);
        vm.prank(ALICE);
        gate.pinRavenRoot(root);
        gate.pinRavenRoot(root);
        require(gate.ravenRoot() == root);
        vm.expectRevert(RavenMintGate.RootAlreadySet.selector);
        gate.pinRavenRoot(bytes32(uint256(1)));
    }

    function testNoLateOrZeroRoot() public {
        vm.expectRevert(RavenMintGate.InvalidConfiguration.selector);
        gate.pinRavenRoot(bytes32(0));
        vm.warp(1100);
        vm.expectRevert(RavenMintGate.InvalidConfiguration.selector);
        gate.pinRavenRoot(root);
    }

    function testTierWindowsAndDuplicateClaim() public {
        gate.pinRavenRoot(root);
        vm.warp(1100);
        vm.expectRevert(RavenMintGate.OutsideMintWindow.selector);
        vm.prank(BOB);
        gate.claim(2,proofOf(a));
        vm.prank(ALICE);
        gate.claim(1,proofOf(b));
        require(gate.ravenClaimed(ALICE));
        vm.expectRevert(RavenMintGate.AlreadyClaimed.selector);
        vm.prank(ALICE);
        gate.claim(1,proofOf(b));
        vm.warp(1200);
        vm.prank(BOB);
        gate.claim(2,proofOf(a));
        require(gate.ravenClaimed(BOB));
        vm.warp(1300);
        vm.expectRevert(RavenMintGate.OutsideMintWindow.selector);
        vm.prank(BOB);
        gate.claim(2,proofOf(a));
    }

    function testWalletTierAndContractBinding() public {
        gate.pinRavenRoot(root);
        GateHarness other = new GateHarness(address(this),1100,1200,1300);
        other.pinRavenRoot(root);
        vm.warp(1100);
        vm.expectRevert(RavenMintGate.InvalidProof.selector);
        vm.prank(BOB);
        gate.claim(1,proofOf(b));
        vm.expectRevert(RavenMintGate.InvalidProof.selector);
        vm.prank(ALICE);
        other.claim(1,proofOf(b));
        vm.warp(1200);
        vm.expectRevert(RavenMintGate.InvalidProof.selector);
        vm.prank(ALICE);
        gate.claim(2,proofOf(b));
    }

    function testChainBindingAndNoRoot() public {
        vm.expectRevert(RavenMintGate.RootNotSet.selector);
        vm.prank(ALICE);
        gate.claim(1,proofOf(b));
        gate.pinRavenRoot(root);
        vm.chainId(block.chainid + 1);
        vm.warp(1100);
        vm.expectRevert(RavenMintGate.InvalidProof.selector);
        vm.prank(ALICE);
        gate.claim(1,proofOf(b));
    }
}
