// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MockUSDG} from "../src/mocks/MockUSDG.sol";
import {MockWallEngine} from "../src/mocks/MockWallEngine.sol";
import {CrewRegistry} from "../src/CrewRegistry.sol";
import {SeasonManager} from "../src/SeasonManager.sol";

contract SeasonManagerTest is Test {
    MockUSDG internal usdg;
    MockWallEngine internal engine;
    CrewRegistry internal crews;
    SeasonManager internal seasons;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal dave = makeAddr("dave");
    address internal sponsor = makeAddr("sponsor");
    address internal treasury = makeAddr("treasury");

    uint64 internal constant WEEK = 7 days;

    function setUp() public {
        vm.warp(1_000_000);
        usdg = new MockUSDG();
        engine = new MockWallEngine();
        crews = new CrewRegistry();
        seasons = new SeasonManager(address(engine), address(crews), address(usdg));
        seasons.setGame(address(this)); // test contract acts as PixoGame

        usdg.mint(sponsor, 1_000e6);
        vm.prank(sponsor);
        usdg.approve(address(seasons), type(uint256).max);
    }

    function _start() internal returns (uint256 seasonId) {
        seasonId = seasons.startSeason(WEEK);
    }

    function _sponsor(uint256 wallId, uint256 amount) internal {
        vm.prank(sponsor);
        seasons.sponsorPool(wallId, amount);
    }

    // ---------------------------------------------------------------------
    // Season lifecycle
    // ---------------------------------------------------------------------

    function test_StartSeason() public {
        uint256 id = _start();
        assertEq(id, 1);
        assertEq(seasons.currentSeasonId(), 1);
        assertEq(seasons.seasonCount(), 1);
        (uint64 startAt, uint64 endAt, bool settled) = seasons.seasons(1);
        assertEq(startAt, uint64(block.timestamp));
        assertEq(endAt, uint64(block.timestamp) + WEEK);
        assertFalse(settled);
        assertEq(seasons.activeSeasonId(), 1);
    }

    function test_RevertWhen_StartSeasonNotGame() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.NotGame.selector, alice));
        seasons.startSeason(WEEK);
    }

    function test_RevertWhen_StartSeasonInvalidDuration() public {
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.InvalidDuration.selector, 0));
        seasons.startSeason(0);

        vm.expectRevert(abi.encodeWithSelector(SeasonManager.InvalidDuration.selector, 3599));
        seasons.startSeason(3599);

        vm.expectRevert(abi.encodeWithSelector(SeasonManager.InvalidDuration.selector, 30 days + 1));
        seasons.startSeason(30 days + 1);

        // min and max boundaries are accepted
        seasons.startSeason(1 hours);
        // settle, then max is fine
        vm.warp(block.timestamp + 1 hours);
        seasons.settleSeason(1);
        seasons.startSeason(30 days);
        assertEq(seasons.currentSeasonId(), 2);
    }

    function test_RevertWhen_StartSeasonPreviousUnsettled() public {
        _start();
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.PreviousSeasonUnsettled.selector, 1));
        seasons.startSeason(WEEK);
    }

    function test_SetGame_OnlyOnce() public {
        vm.expectRevert(SeasonManager.GameAlreadySet.selector);
        seasons.setGame(alice);

        SeasonManager fresh = new SeasonManager(address(engine), address(crews), address(usdg));
        vm.expectRevert(SeasonManager.ZeroAddress.selector);
        fresh.setGame(address(0));
    }

    function test_RevertWhen_ConstructZeroAddress() public {
        vm.expectRevert(SeasonManager.ZeroAddress.selector);
        new SeasonManager(address(0), address(crews), address(usdg));
        vm.expectRevert(SeasonManager.ZeroAddress.selector);
        new SeasonManager(address(engine), address(0), address(usdg));
        vm.expectRevert(SeasonManager.ZeroAddress.selector);
        new SeasonManager(address(engine), address(crews), address(0));
    }

    function test_ActiveSeasonId_Transitions() public view {
        assertEq(seasons.activeSeasonId(), 0); // before any season
    }

    function test_ActiveSeasonId_BeforeAfter() public {
        uint256 id = _start();
        assertEq(seasons.activeSeasonId(), id);

        (, uint64 endAt,) = seasons.seasons(id);
        vm.warp(endAt - 1);
        assertEq(seasons.activeSeasonId(), id);
        vm.warp(endAt);
        assertEq(seasons.activeSeasonId(), 0);
    }

    // ---------------------------------------------------------------------
    // Sponsoring
    // ---------------------------------------------------------------------

    function test_SponsorPool() public {
        uint256 id = _start();
        _sponsor(2, 25e6);
        _sponsor(2, 5e6);

        assertEq(seasons.pools(id, 2), 30e6);
        assertEq(usdg.balanceOf(address(seasons)), 30e6);
        assertEq(usdg.balanceOf(sponsor), 1_000e6 - 30e6);
    }

    function test_RevertWhen_SponsorInvalid() public {
        vm.prank(sponsor);
        vm.expectRevert(SeasonManager.NoActiveSeason.selector);
        seasons.sponsorPool(0, 1e6);

        _start();

        vm.prank(sponsor);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.InvalidWall.selector, 8));
        seasons.sponsorPool(8, 1e6);

        vm.prank(sponsor);
        vm.expectRevert(SeasonManager.ZeroAmount.selector);
        seasons.sponsorPool(0, 0);

        // after the season ends sponsors can no longer add to it
        vm.warp(block.timestamp + WEEK);
        vm.prank(sponsor);
        vm.expectRevert(SeasonManager.NoActiveSeason.selector);
        seasons.sponsorPool(0, 1e6);
    }

    // ---------------------------------------------------------------------
    // Contributions
    // ---------------------------------------------------------------------

    function test_RecordContribution() public {
        uint256 id = _start();
        seasons.recordContribution(1, alice, 4);
        seasons.recordContribution(1, alice, 3);
        seasons.recordContribution(1, bob, 5);

        assertEq(seasons.contributionScore(id, 1, alice), 7);
        assertEq(seasons.contributionScore(id, 1, bob), 5);
        assertEq(seasons.totalScore(id, 1), 12);
    }

    function test_RevertWhen_RecordContributionInvalid() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.NotGame.selector, alice));
        seasons.recordContribution(1, alice, 1);

        vm.expectRevert(SeasonManager.NoActiveSeason.selector);
        seasons.recordContribution(1, alice, 1);

        _start();

        vm.expectRevert(SeasonManager.InvalidContribution.selector);
        seasons.recordContribution(0, alice, 1);
        vm.expectRevert(SeasonManager.InvalidContribution.selector);
        seasons.recordContribution(1, address(0), 1);
        vm.expectRevert(SeasonManager.InvalidContribution.selector);
        seasons.recordContribution(1, alice, 0);
    }

    // ---------------------------------------------------------------------
    // Settlement & prizes
    // ---------------------------------------------------------------------

    function test_SettleAndClaimProRata() public {
        uint256 id = _start();

        // Crew 1 wins wall 0 with 12 cells; crew 2 owns wall 1 with 4 cells.
        engine.setShare(0, 1, 12);
        engine.setShare(1, 2, 4);

        seasons.recordContribution(1, alice, 4);
        seasons.recordContribution(1, dave, 8);
        seasons.recordContribution(2, bob, 4);

        _sponsor(0, 12e6);
        _sponsor(1, 4e6);

        (, uint64 endAt,) = seasons.seasons(id);
        vm.warp(endAt);
        seasons.settleSeason(id);

        assertEq(seasons.championCrew(id, 0), 1);
        assertEq(seasons.championCrew(id, 1), 2);
        assertEq(seasons.championPool(id, 0), 12e6);
        assertEq(seasons.championPool(id, 1), 4e6);
        assertEq(seasons.totalReserved(), 16e6);

        assertEq(seasons.claimablePrize(id, 0, alice), 4e6);
        assertEq(seasons.claimablePrize(id, 0, dave), 8e6);
        assertEq(seasons.claimablePrize(id, 1, bob), 4e6);
        assertEq(seasons.claimablePrize(id, 0, bob), 0);

        vm.prank(alice);
        uint256 alicePrize = seasons.claimPrize(id, 0);
        assertEq(alicePrize, 4e6);
        assertEq(usdg.balanceOf(alice), 4e6);

        vm.prank(dave);
        uint256 davePrize = seasons.claimPrize(id, 0);
        assertEq(davePrize, 8e6);
        assertEq(usdg.balanceOf(dave), 8e6);

        vm.prank(bob);
        uint256 bobPrize = seasons.claimPrize(id, 1);
        assertEq(bobPrize, 4e6);
        assertEq(usdg.balanceOf(bob), 4e6);

        assertEq(seasons.totalReserved(), 0);
        assertEq(seasons.totalPrizesPaid(), 16e6);
        assertEq(usdg.balanceOf(address(seasons)), 0);
        assertEq(seasons.claimablePrize(id, 0, alice), 0);

        // Double claim rejected.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.AlreadyClaimed.selector, id, 0, alice));
        seasons.claimPrize(id, 0);

        // Non-contributor rejected.
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.NoContribution.selector, id, 0, stranger));
        seasons.claimPrize(id, 0);
    }

    function test_RevertWhen_SettleInvalid() public {
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.SeasonNotFound.selector, 1));
        seasons.settleSeason(1);

        uint256 id = _start();
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.SeasonNotEnded.selector, id, uint64(block.timestamp) + WEEK));
        seasons.settleSeason(id);

        vm.warp(block.timestamp + WEEK);
        seasons.settleSeason(id);

        vm.expectRevert(abi.encodeWithSelector(SeasonManager.SeasonAlreadySettled.selector, id));
        seasons.settleSeason(id);
    }

    function test_RevertWhen_ClaimInvalid() public {
        // No season.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.SeasonNotFound.selector, 1));
        seasons.claimPrize(1, 0);

        uint256 id = _start();
        engine.setShare(0, 1, 4);
        seasons.recordContribution(1, alice, 4);
        _sponsor(0, 4e6);

        // Season not ended.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.SeasonNotEnded.selector, id, uint64(block.timestamp) + WEEK));
        seasons.claimPrize(id, 0);

        vm.warp(block.timestamp + WEEK);
        seasons.settleSeason(id);

        // Invalid wall id is checked first.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.InvalidWall.selector, 8));
        seasons.claimPrize(id, 8);

        // Wall with no champion.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonManager.NoChampion.selector, id, 4));
        seasons.claimPrize(id, 4);
    }

    function test_BlankWallPoolCanBeSweptByOwner() public {
        uint256 id = _start();
        _sponsor(3, 5e6);

        vm.warp(block.timestamp + WEEK);
        seasons.settleSeason(id);

        assertEq(seasons.championCrew(id, 3), 0);
        assertEq(seasons.championPool(id, 3), 0);
        assertEq(seasons.totalReserved(), 0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        seasons.sweepUnallocated(id, 3, alice);

        seasons.sweepUnallocated(id, 3, treasury);
        assertEq(usdg.balanceOf(treasury), 5e6);
        assertEq(usdg.balanceOf(address(seasons)), 0);

        vm.expectRevert(abi.encodeWithSelector(SeasonManager.NoPoolToSweep.selector, id, 3));
        seasons.sweepUnallocated(id, 3, treasury);
    }

    function test_RevertWhen_SweepAllocatedPool() public {
        uint256 id = _start();
        engine.setShare(0, 1, 4);
        seasons.recordContribution(1, alice, 4);
        _sponsor(0, 5e6);

        vm.warp(block.timestamp + WEEK);
        seasons.settleSeason(id);

        vm.expectRevert(abi.encodeWithSelector(SeasonManager.PoolIsAllocated.selector, id, 0));
        seasons.sweepUnallocated(id, 0, treasury);
    }

    function test_SecondSeasonWorksAfterSettlement() public {
        uint256 first = _start();
        engine.setShare(0, 1, 4);
        seasons.recordContribution(1, alice, 4);
        _sponsor(0, 4e6);

        vm.warp(block.timestamp + WEEK);
        seasons.settleSeason(first);

        uint256 second = seasons.startSeason(1 days);
        assertEq(second, 2);
        assertEq(seasons.activeSeasonId(), 2);

        // Old season scores remain isolated from the new season.
        assertEq(seasons.contributionScore(second, 1, alice), 0);
        assertEq(seasons.contributionScore(first, 1, alice), 4);

        // Old prize still claimable after a new season starts.
        vm.prank(alice);
        assertEq(seasons.claimPrize(first, 0), 4e6);
    }

    function testFuzz_PrizesNeverExceedPool(uint96 aliceScore, uint96 daveScore, uint96 pool) public {
        uint256 id = _start();
        uint256 a = bound(uint256(aliceScore), 1, 10_000);
        uint256 d = bound(uint256(daveScore), 1, 10_000);
        uint256 p = bound(uint256(pool), 1, 1_000e6);

        engine.setShare(0, 1, 1);
        seasons.recordContribution(1, alice, uint32(a));
        seasons.recordContribution(1, dave, uint32(d));
        _sponsor(0, p);

        vm.warp(block.timestamp + WEEK);
        seasons.settleSeason(id);

        uint256 expectedAlice = (p * a) / (a + d);
        uint256 expectedDave = (p * d) / (a + d);

        uint256 claimed;
        if (expectedAlice == 0) {
            vm.prank(alice);
            vm.expectRevert(SeasonManager.NothingToClaim.selector);
            seasons.claimPrize(id, 0);
        } else {
            vm.prank(alice);
            uint256 alicePrize = seasons.claimPrize(id, 0);
            assertEq(alicePrize, expectedAlice);
            claimed += alicePrize;
        }

        if (expectedDave == 0) {
            vm.prank(dave);
            vm.expectRevert(SeasonManager.NothingToClaim.selector);
            seasons.claimPrize(id, 0);
        } else {
            vm.prank(dave);
            uint256 davePrize = seasons.claimPrize(id, 0);
            assertEq(davePrize, expectedDave);
            claimed += davePrize;
        }

        assertLe(claimed, p);
        assertEq(seasons.totalReserved(), p - claimed); // only rounding dust remains
        assertLe(seasons.totalReserved(), 1);
    }
}
