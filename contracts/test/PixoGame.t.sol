// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {MockUSDG} from "../src/mocks/MockUSDG.sol";
import {MockWallEngine} from "../src/mocks/MockWallEngine.sol";
import {PaintShop} from "../src/PaintShop.sol";
import {CrewRegistry} from "../src/CrewRegistry.sol";
import {TemplateRegistry} from "../src/TemplateRegistry.sol";
import {SeasonManager} from "../src/SeasonManager.sol";
import {PixoGame} from "../src/PixoGame.sol";

contract PixoGameTest is Test {
    MockUSDG internal usdg;
    PaintShop internal shop;
    CrewRegistry internal crews;
    TemplateRegistry internal templates;
    MockWallEngine internal engine;
    SeasonManager internal seasons;
    PixoGame internal game;

    address internal treasury = makeAddr("treasury");
    address internal artist = makeAddr("artist");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal dave = makeAddr("dave");
    address internal sponsor = makeAddr("sponsor");

    uint256 internal templateId; // 2x2, royalty 0.5 USDG
    uint64 internal constant SEASON_DURATION = 2 days;

    function setUp() public {
        vm.warp(1_000_000);
        usdg = new MockUSDG();
        shop = new PaintShop(address(usdg), treasury);
        crews = new CrewRegistry();
        templates = new TemplateRegistry(address(usdg));
        engine = new MockWallEngine();
        seasons = new SeasonManager(address(engine), address(crews), address(usdg));
        game = new PixoGame(
            address(engine), address(shop), address(crews), address(templates), address(seasons)
        );

        engine.setGame(address(game));
        templates.setGame(address(game));
        seasons.setGame(address(game));
        shop.setSpender(address(game), true);

        // Official built-in template: 2x2 cells, colours 1,2,3,4, royalty 0.5 USDG.
        templateId = templates.mintBuiltin(artist, 2, 2, hex"01020304", 500_000);

        // Genesis season (owner = this test contract).
        game.startSeason(SEASON_DURATION);
    }

    function _fund(address who) internal {
        usdg.mint(who, 100e6);
        vm.startPrank(who);
        usdg.approve(address(shop), type(uint256).max);
        usdg.approve(address(templates), type(uint256).max);
        shop.claimDailyPaint();
        vm.stopPrank();
    }

    function _crew(address captain, string memory name) internal returns (uint32) {
        vm.prank(captain);
        return crews.createCrew(name);
    }

    // ---------------------------------------------------------------------
    // Full flow
    // ---------------------------------------------------------------------

    function test_FullSeasonFlow() public {
        uint32 crew1 = _crew(alice, "Crew One");
        uint32 crew2 = _crew(bob, "Crew Two");
        vm.prank(dave);
        crews.joinCrew(crew1);

        _fund(alice);
        _fund(bob);
        _fund(dave);

        // Alice paints a 2x2 block with the default template.
        vm.prank(alice);
        uint64 cost = game.paint(0, templateId, 0, 0);
        assertEq(cost, 4);
        assertEq(shop.paintBalance(alice), 96);
        assertEq(engine.controlShare(0, crew1), 4);
        assertEq(templates.getTemplate(templateId).uses, 1);
        assertEq(templates.claimableRoyalties(artist), 500_000);
        assertEq(usdg.balanceOf(alice), 100e6 - 500_000);
        assertEq(seasons.contributionScore(1, crew1, alice), 4);

        // Artist claims the royalty in USDG.
        vm.prank(artist);
        assertEq(templates.claimRoyalty(), 500_000);
        assertEq(usdg.balanceOf(artist), 500_000);

        // Dave (same crew) paints two more blocks -> 8 cells.
        vm.startPrank(dave);
        game.paint(0, templateId, 4, 0);
        game.paint(0, templateId, 8, 0);
        vm.stopPrank();
        assertEq(seasons.contributionScore(1, crew1, dave), 8);
        assertEq(seasons.contributionScore(1, crew1, alice), 4);
        assertEq(seasons.totalScore(1, crew1), 12);
        assertEq(engine.controlShare(0, crew1), 12);

        // Bob (rival crew) paints one block -> 4 cells.
        vm.prank(bob);
        game.paint(0, templateId, 12, 0);
        assertEq(seasons.contributionScore(1, crew2, bob), 4);
        assertEq(engine.controlShare(0, crew2), 4);

        // Alice buys a 1 USDG paint pack.
        uint256 aliceUsdgBefore = usdg.balanceOf(alice);
        uint256 alicePaintBefore = shop.paintBalance(alice);
        vm.prank(alice);
        uint256 credits = shop.buyPaint(1e6);
        assertEq(credits, 1_000);
        assertEq(shop.paintBalance(alice), alicePaintBefore + 1_000);
        assertEq(usdg.balanceOf(alice), aliceUsdgBefore - 1e6);

        // Sponsor funds wall 0's prize pool with 12 USDG.
        usdg.mint(sponsor, 12e6);
        vm.startPrank(sponsor);
        usdg.approve(address(seasons), type(uint256).max);
        seasons.sponsorPool(0, 12e6);
        vm.stopPrank();
        assertEq(seasons.pools(1, 0), 12e6);

        // Season ends; anyone settles.
        (, uint64 endAt,) = seasons.seasons(1);
        vm.warp(endAt);
        assertEq(seasons.activeSeasonId(), 0);
        seasons.settleSeason(1);

        assertEq(seasons.championCrew(1, 0), crew1); // 12 cells vs 4
        assertEq(seasons.championPool(1, 0), 12e6);
        assertEq(seasons.totalReserved(), 12e6);

        // Winning crew members claim pro-rata: alice 4/12, dave 8/12.
        vm.prank(alice);
        uint256 alicePrize = seasons.claimPrize(1, 0);
        assertEq(alicePrize, 4e6);
        assertEq(usdg.balanceOf(alice), aliceUsdgBefore - 1e6 + 4e6); // pack purchase + prize

        vm.prank(dave);
        uint256 davePrize = seasons.claimPrize(1, 0);
        assertEq(davePrize, 8e6);
        assertEq(usdg.balanceOf(dave), 100e6 - 2 * 500_000 + 8e6); // two royalties + prize

        assertEq(seasons.totalReserved(), 0);
        assertEq(seasons.totalPrizesPaid(), 12e6);

        // Losing crew member cannot claim.
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.NoContribution.selector, 1, 0, bob));
        seasons.claimPrize(1, 0);

        // Owner starts season 2 -> walls are reset atomically.
        game.startSeason(1 days);
        assertEq(seasons.currentSeasonId(), 2);
        assertEq(seasons.activeSeasonId(), 2);
        assertEq(engine.controlShare(0, crew1), 0);
        assertEq(engine.controlShare(0, crew2), 0);

        // Painting in season 2 records fresh scores.
        vm.prank(alice);
        game.paint(0, templateId, 0, 0);
        assertEq(seasons.contributionScore(2, crew1, alice), 4);
        assertEq(seasons.contributionScore(1, crew1, alice), 4);
    }

    // ---------------------------------------------------------------------
    // Quotes & validation
    // ---------------------------------------------------------------------

    function test_QuotePaint() public {
        uint32 crew1 = _crew(alice, "Crew One");
        (uint64 cost, uint32 empty, uint32 own, uint32 enemy, uint32 crewId) =
            game.quotePaint(0, templateId, 0, 0, alice);
        assertEq(cost, 4);
        assertEq(empty, 4);
        assertEq(own, 0);
        assertEq(enemy, 0);
        assertEq(crewId, crew1);
    }

    function test_RevertWhen_QuoteNotInCrew() public {
        vm.expectRevert(abi.encodeWithSelector(PixoGame.NotInCrew.selector, alice));
        game.quotePaint(0, templateId, 0, 0, alice);
    }

    function test_RevertWhen_PaintNotInCrew() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PixoGame.NotInCrew.selector, alice));
        game.paint(0, templateId, 0, 0);
    }

    function test_RevertWhen_InvalidWall() public {
        _crew(alice, "Crew One");
        _fund(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PixoGame.InvalidWall.selector, 8));
        game.paint(8, templateId, 0, 0);

        vm.expectRevert(abi.encodeWithSelector(PixoGame.InvalidWall.selector, 8));
        game.quotePaint(8, templateId, 0, 0, alice);
    }

    function test_RevertWhen_NoActiveSeason() public {
        _crew(alice, "Crew One");
        _fund(alice);
        (, uint64 endAt,) = seasons.seasons(1);
        vm.warp(endAt);

        vm.prank(alice);
        vm.expectRevert(PixoGame.NoActiveSeason.selector);
        game.paint(0, templateId, 0, 0);
    }

    function test_RevertWhen_TemplateNotApproved() public {
        _crew(alice, "Crew One");
        _fund(alice);

        vm.prank(alice);
        uint256 tokenId = templates.createTemplate(1, 1, hex"01", 0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PixoGame.TemplateNotApproved.selector, tokenId));
        game.paint(0, tokenId, 0, 0);

        vm.expectRevert(abi.encodeWithSelector(PixoGame.TemplateNotApproved.selector, tokenId));
        game.quotePaint(0, tokenId, 0, 0, alice);
    }

    function test_RevertWhen_TemplateMissing() public {
        _crew(alice, "Crew One");
        _fund(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TemplateRegistry.TemplateNotFound.selector, 999));
        game.paint(0, 999, 0, 0);
    }

    function test_RevertWhen_InsufficientPaint() public {
        _crew(alice, "Crew One");
        usdg.mint(alice, 10e6);
        vm.startPrank(alice);
        usdg.approve(address(shop), type(uint256).max);
        usdg.approve(address(templates), type(uint256).max);
        // No daily faucet claim -> 0 paint credits.
        vm.expectRevert(abi.encodeWithSelector(PaintShop.InsufficientPaint.selector, alice, 0, 4));
        game.paint(0, templateId, 0, 0);
        vm.stopPrank();
    }

    function test_RevertWhen_RoyaltyNotApproved() public {
        _crew(alice, "Crew One");
        vm.prank(alice);
        shop.claimDailyPaint();

        // No USDG approval for TemplateRegistry -> royalty transfer fails and whole paint reverts.
        vm.prank(alice);
        vm.expectRevert();
        game.paint(0, templateId, 0, 0);
        assertEq(engine.controlShare(0, 1), 0);
    }

    // ---------------------------------------------------------------------
    // Pause & admin
    // ---------------------------------------------------------------------

    function test_PauseBlocksPaint() public {
        _crew(alice, "Crew One");
        _fund(alice);

        game.pause();
        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        game.paint(0, templateId, 0, 0);

        game.unpause();
        vm.prank(alice);
        assertEq(game.paint(0, templateId, 0, 0), 4);
    }

    function test_PauseOnlyOwner() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        game.pause();

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        game.unpause();

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        game.startSeason(1 days);
    }

    // ---------------------------------------------------------------------
    // Free-to-play path (zero royalty)
    // ---------------------------------------------------------------------

    function test_FreeToPlayPath_ZeroRoyaltyTemplate() public {
        uint256 freeTemplate = templates.mintBuiltin(artist, 1, 1, hex"05", 0);
        uint32 crew1 = _crew(alice, "Crew One");

        // Alice only claims the daily faucet: no USDG, no approvals.
        vm.prank(alice);
        shop.claimDailyPaint();
        assertEq(shop.paintBalance(alice), 100);

        vm.prank(alice);
        uint64 cost = game.paint(3, freeTemplate, 31, 31);
        assertEq(cost, 1);
        assertEq(shop.paintBalance(alice), 99);
        assertEq(engine.controlShare(3, crew1), 1);
        assertEq(templates.getTemplate(freeTemplate).uses, 1);
        assertEq(seasons.contributionScore(1, crew1, alice), 1);
    }

    function test_RevertWhen_ConstructorZeroAddress() public {
        vm.expectRevert(PixoGame.ZeroAddress.selector);
        new PixoGame(address(0), address(shop), address(crews), address(templates), address(seasons));
        vm.expectRevert(PixoGame.ZeroAddress.selector);
        new PixoGame(address(engine), address(shop), address(crews), address(0), address(seasons));
    }
}
