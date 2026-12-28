// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {MockUSDG} from "../src/mocks/MockUSDG.sol";
import {TemplateRegistry} from "../src/TemplateRegistry.sol";

contract TemplateRegistryTest is Test {
    MockUSDG internal usdg;
    TemplateRegistry internal registry;

    address internal game = makeAddr("game");
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");

    bytes internal constant DATA_2X2 = hex"01020304";

    function setUp() public {
        usdg = new MockUSDG();
        registry = new TemplateRegistry(address(usdg));
        registry.setGame(game);

        usdg.mint(alice, 100e6);
        vm.prank(alice);
        usdg.approve(address(registry), type(uint256).max);
    }

    function _createDefault() internal returns (uint256 tokenId) {
        vm.prank(creator);
        tokenId = registry.createTemplate(2, 2, DATA_2X2, 500_000);
    }

    function test_CreateTemplate() public {
        uint256 tokenId = _createDefault();

        assertEq(tokenId, 1);
        assertEq(registry.nextTemplateId(), 2);
        assertEq(registry.templateCount(), 1);
        assertEq(registry.ownerOf(1), creator);
        assertEq(registry.balanceOf(creator), 1);

        TemplateRegistry.Template memory t = registry.getTemplate(1);
        assertEq(t.creator, creator);
        assertEq(t.width, 2);
        assertEq(t.height, 2);
        assertEq(t.data, DATA_2X2);
        assertEq(t.royaltyPerUse, 500_000);
        assertFalse(t.approved);
        assertFalse(t.builtin);
        assertEq(t.uses, 0);
    }

    function test_MintBuiltin() public {
        uint256 tokenId = registry.mintBuiltin(creator, 2, 2, DATA_2X2, 0);
        assertEq(registry.ownerOf(tokenId), creator);
        TemplateRegistry.Template memory t = registry.getTemplate(tokenId);
        assertEq(t.creator, creator);
        assertTrue(t.approved);
        assertTrue(t.builtin);
        assertEq(t.royaltyPerUse, 0);
    }

    function test_RevertWhen_CreateInvalid() public {
        vm.startPrank(creator);

        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.InvalidDimensions.selector, 0, 2));
        registry.createTemplate(0, 2, DATA_2X2, 0);

        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.InvalidDimensions.selector, 9, 2));
        registry.createTemplate(9, 2, new bytes(18), 0);

        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.DataLengthMismatch.selector, 4, 3));
        registry.createTemplate(2, 2, hex"010203", 0);

        vm.expectRevert(TemplateRegistry.EmptyTemplate.selector);
        registry.createTemplate(2, 2, hex"00000000", 0);

        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.InvalidColor.selector, 17));
        registry.createTemplate(2, 2, hex"01021104", 0);

        vm.expectRevert(
            abi.encodeWithSelector(TemplateRegistry.RoyaltyTooHigh.selector, 10_000_001, 10_000_000)
        );
        registry.createTemplate(2, 2, DATA_2X2, 10_000_001);

        vm.stopPrank();
    }

    function test_RevertWhen_MintBuiltinNotOwner() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        registry.mintBuiltin(creator, 2, 2, DATA_2X2, 0);
    }

    function test_ApproveAndUseTemplate_RoyaltyFlow() public {
        uint256 tokenId = _createDefault();

        // Unapproved templates cannot be used.
        vm.prank(game);
        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.TemplateNotApproved.selector, tokenId));
        registry.useTemplate(alice, tokenId);

        registry.setApproved(tokenId, true);

        vm.prank(game);
        uint256 royalty = registry.useTemplate(alice, tokenId);

        assertEq(royalty, 500_000);
        assertEq(usdg.balanceOf(alice), 100e6 - 500_000);
        assertEq(usdg.balanceOf(address(registry)), 500_000);
        assertEq(registry.claimableRoyalties(creator), 500_000);
        assertEq(registry.totalClaimable(), 500_000);
        assertEq(registry.getTemplate(tokenId).uses, 1);

        // Second use accumulates.
        vm.prank(game);
        registry.useTemplate(alice, tokenId);
        assertEq(registry.claimableRoyalties(creator), 1_000_000);
        assertEq(registry.getTemplate(tokenId).uses, 2);

        // Creator claims all accrued royalties.
        vm.prank(creator);
        uint256 claimed = registry.claimRoyalty();
        assertEq(claimed, 1_000_000);
        assertEq(usdg.balanceOf(creator), 1_000_000);
        assertEq(usdg.balanceOf(address(registry)), 0);
        assertEq(registry.claimableRoyalties(creator), 0);
        assertEq(registry.totalClaimable(), 0);

        vm.prank(creator);
        vm.expectRevert(TemplateRegistry.NothingToClaim.selector);
        registry.claimRoyalty();
    }

    function test_UseTemplate_ZeroRoyalty() public {
        uint256 tokenId = registry.mintBuiltin(creator, 1, 1, hex"01", 0);

        // Alice has not approved USDG and has no balance left in this test; zero royalty needs no transfer.
        vm.prank(game);
        uint256 royalty = registry.useTemplate(makeAddr("broke"), tokenId);
        assertEq(royalty, 0);
        assertEq(registry.getTemplate(tokenId).uses, 1);
        assertEq(registry.claimableRoyalties(creator), 0);
    }

    function test_RevertWhen_UseNotGame() public {
        uint256 tokenId = registry.mintBuiltin(creator, 1, 1, hex"01", 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.NotGame.selector, alice));
        registry.useTemplate(alice, tokenId);
    }

    function test_RevertWhen_UseMissingTemplate() public {
        vm.prank(game);
        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.TemplateNotFound.selector, 77));
        registry.useTemplate(alice, 77);
    }

    function test_SetRoyalty() public {
        uint256 tokenId = _createDefault();

        vm.prank(creator);
        registry.setRoyalty(tokenId, 1_000_000);
        assertEq(registry.getTemplate(tokenId).royaltyPerUse, 1_000_000);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.NotCreator.selector, alice, creator));
        registry.setRoyalty(tokenId, 0);

        vm.prank(creator);
        vm.expectRevert(
            abi.encodeWithSelector(TemplateRegistry.RoyaltyTooHigh.selector, 10_000_001, 10_000_000)
        );
        registry.setRoyalty(tokenId, 10_000_001);

        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.TemplateNotFound.selector, 99));
        registry.setRoyalty(99, 0);
    }

    function test_SetApproved_OnlyOwnerAndExists() public {
        uint256 tokenId = _createDefault();
        registry.setApproved(tokenId, true);
        assertTrue(registry.getTemplate(tokenId).approved);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        registry.setApproved(tokenId, false);

        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.TemplateNotFound.selector, 123));
        registry.setApproved(123, true);
    }

    function test_SetGame_OnlyOnce() public {
        vm.expectRevert(TemplateRegistry.GameAlreadySet.selector);
        registry.setGame(makeAddr("otherGame"));

        TemplateRegistry fresh = new TemplateRegistry(address(usdg));
        vm.expectRevert(TemplateRegistry.ZeroAddress.selector);
        fresh.setGame(address(0));

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        fresh.setGame(game);
    }

    function test_RevertWhen_ConstructZeroUsdg() public {
        vm.expectRevert(TemplateRegistry.ZeroAddress.selector);
        new TemplateRegistry(address(0));
    }

    function test_GetMissingTemplateReverts() public {
        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.TemplateNotFound.selector, 5));
        registry.getTemplate(5);
    }

    function test_SupportsERC721Interface() public view {
        assertTrue(registry.supportsInterface(0x80ac58cd)); // ERC-721
    }

    function testFuzz_RoyaltyCap(uint256 royalty) public {
        royalty = bound(royalty, 0, 10_000_000);
        vm.prank(creator);
        uint256 tokenId = registry.createTemplate(1, 1, hex"01", royalty);
        assertEq(registry.getTemplate(tokenId).royaltyPerUse, royalty);
    }
}
