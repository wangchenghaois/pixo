// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MockUSDG} from "../src/mocks/MockUSDG.sol";
import {PaintShop} from "../src/PaintShop.sol";

contract PaintShopTest is Test {
    MockUSDG internal usdg;
    PaintShop internal shop;

    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal game = makeAddr("game");

    function setUp() public {
        usdg = new MockUSDG();
        shop = new PaintShop(address(usdg), treasury);
        shop.setSpender(game, true);

        usdg.mint(alice, 1_000e6);
        vm.prank(alice);
        usdg.approve(address(shop), type(uint256).max);
    }

    function test_Constants() public view {
        assertEq(address(shop.usdg()), address(usdg));
        assertEq(shop.treasury(), treasury);
        assertEq(shop.CREDITS_PER_USDG(), 1_000);
        assertEq(shop.DAILY_FAUCET(), 100);
        assertEq(shop.FAUCET_COOLDOWN(), 1 days);
        assertEq(usdg.decimals(), 6);
    }

    function test_QuoteBuy() public view {
        assertEq(shop.quoteBuy(1e6), 1_000);
        assertEq(shop.quoteBuy(100_000), 100);
        assertEq(shop.quoteBuy(2_500_000), 2_500);
    }

    function test_BuyPaint() public {
        uint256 treasuryBefore = usdg.balanceOf(treasury);
        uint256 aliceBefore = usdg.balanceOf(alice);

        vm.prank(alice);
        uint256 credits = shop.buyPaint(2_500_000); // 2.5 USDG

        assertEq(credits, 2_500);
        assertEq(shop.paintBalance(alice), 2_500);
        assertEq(usdg.balanceOf(treasury), treasuryBefore + 2_500_000);
        assertEq(usdg.balanceOf(alice), aliceBefore - 2_500_000);
        assertEq(usdg.balanceOf(address(shop)), 0); // funds go straight to treasury
    }

    function test_BuyPaint_TreasuryIsAlsoBuyer() public {
        address selfTreasury = makeAddr("selfTreasury");
        PaintShop selfShop = new PaintShop(address(usdg), selfTreasury);
        usdg.mint(selfTreasury, 10e6);

        vm.startPrank(selfTreasury);
        usdg.approve(address(selfShop), type(uint256).max);
        uint256 credits = selfShop.buyPaint(1e6);
        vm.stopPrank();

        assertEq(credits, 1_000);
        assertEq(selfShop.paintBalance(selfTreasury), 1_000);
        assertEq(usdg.balanceOf(selfTreasury), 10e6); // self-transfer leaves balance unchanged
    }

    function test_BuyPaint_MinimumBoundary() public {
        uint256 minimum = shop.MIN_PURCHASE();
        vm.prank(alice);
        uint256 credits = shop.buyPaint(minimum);
        assertEq(credits, 100);
    }

    function test_RevertWhen_BuyBelowMinimum() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PaintShop.PurchaseTooSmall.selector, 99_999, 100_000));
        shop.buyPaint(99_999);
    }

    function test_RevertWhen_BuyWithoutAllowance() public {
        usdg.mint(bob, 10e6);
        vm.prank(bob);
        vm.expectRevert();
        shop.buyPaint(1e6);
    }

    function test_ClaimDailyPaint_FirstImmediate() public {
        vm.prank(bob);
        uint256 credits = shop.claimDailyPaint();
        assertEq(credits, 100);
        assertEq(shop.paintBalance(bob), 100);
        assertEq(shop.lastFaucetAt(bob), block.timestamp);
    }

    function test_ClaimDailyPaint_Cooldown() public {
        vm.warp(10_000);
        vm.prank(bob);
        shop.claimDailyPaint();
        uint256 nextClaimAt = 10_000 + 1 days;

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PaintShop.FaucetCooldown.selector, nextClaimAt));
        shop.claimDailyPaint();

        vm.warp(nextClaimAt - 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PaintShop.FaucetCooldown.selector, nextClaimAt));
        shop.claimDailyPaint();

        vm.warp(nextClaimAt);
        vm.prank(bob);
        uint256 credits = shop.claimDailyPaint();
        assertEq(credits, 100);
        assertEq(shop.paintBalance(bob), 200);
    }

    function test_SpendPaint() public {
        vm.prank(alice);
        shop.buyPaint(1e6); // 1000 credits

        vm.prank(game);
        shop.spendPaint(alice, 140);

        assertEq(shop.paintBalance(alice), 860);
    }

    function test_RevertWhen_SpendNotSpender() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PaintShop.NotSpender.selector, alice));
        shop.spendPaint(bob, 1);
    }

    function test_RevertWhen_SpendInsufficient() public {
        vm.prank(game);
        vm.expectRevert(abi.encodeWithSelector(PaintShop.InsufficientPaint.selector, bob, 0, 1));
        shop.spendPaint(bob, 1);
    }

    function test_RevertWhen_SpendZero() public {
        vm.prank(game);
        vm.expectRevert(PaintShop.ZeroAmount.selector);
        shop.spendPaint(alice, 0);
    }

    function test_GrantPaint_OwnerAndSpender() public {
        shop.grantPaint(bob, 30);
        assertEq(shop.paintBalance(bob), 30);

        vm.prank(game);
        shop.grantPaint(bob, 20);
        assertEq(shop.paintBalance(bob), 50);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PaintShop.NotSpender.selector, alice));
        shop.grantPaint(bob, 1);
    }

    function test_Admin() public {
        address newTreasury = makeAddr("newTreasury");
        shop.setTreasury(newTreasury);
        assertEq(shop.treasury(), newTreasury);

        shop.setSpender(bob, true);
        assertTrue(shop.isSpender(bob));

        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        shop.setTreasury(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        shop.setSpender(alice, true);
        vm.stopPrank();
    }

    function test_RevertWhen_DeployWithZeroAddress() public {
        vm.expectRevert(PaintShop.ZeroAddress.selector);
        new PaintShop(address(0), treasury);
        vm.expectRevert(PaintShop.ZeroAddress.selector);
        new PaintShop(address(usdg), address(0));
    }

    function testFuzz_BuyThenSpend(uint64 usdgAmount, uint96 spendAmount) public {
        usdgAmount = uint64(bound(usdgAmount, 100_000, 1_000e6));
        uint256 credits = shop.quoteBuy(usdgAmount);
        usdg.mint(alice, usdgAmount);
        usdg.mint(treasury, usdgAmount); // always enough balance diff check

        vm.prank(alice);
        uint256 mintedCredits = shop.buyPaint(usdgAmount);
        assertEq(mintedCredits, credits);
        assertEq(shop.paintBalance(alice), credits);

        uint256 toSpend = bound(uint256(spendAmount), 0, credits);
        if (toSpend == 0) return;
        vm.prank(game);
        shop.spendPaint(alice, toSpend);
        assertEq(shop.paintBalance(alice), credits - toSpend);
    }
}
