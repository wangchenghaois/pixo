// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {WallEngineSolidity} from "../src/WallEngineSolidity.sol";
import {IWallEngineAdmin} from "../src/interfaces/IWallEngineAdmin.sol";

contract WallEngineSolidityTest is Test {
    WallEngineSolidity internal engine;
    address internal game = makeAddr("game");
    address internal attacker = makeAddr("attacker");

    function setUp() public {
        engine = new WallEngineSolidity(address(this));
        engine.setGame(game);
    }

    function _assertStats(
        uint64 cost,
        uint32 empty,
        uint32 own,
        uint32 enemy,
        uint64 eCost,
        uint32 eEmpty,
        uint32 eOwn,
        uint32 eEnemy
    ) internal pure {
        assertEq(cost, eCost);
        assertEq(empty, eEmpty);
        assertEq(own, eOwn);
        assertEq(enemy, eEnemy);
    }

    function _paint(
        uint256 wallId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        bytes memory data,
        uint32 crewId
    ) internal returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy) {
        vm.prank(game);
        return engine.paint(wallId, x, y, width, height, data, crewId);
    }

    // ---------------------------------------------------------------------
    // Access control / wiring
    // ---------------------------------------------------------------------

    function test_ConstructorAndSetGame() public {
        assertEq(engine.owner(), address(this));
        assertEq(engine.game(), game);

        vm.expectRevert(WallEngineSolidity.ZeroAddress.selector);
        new WallEngineSolidity(address(0));

        WallEngineSolidity fresh = new WallEngineSolidity(address(this));
        assertEq(fresh.game(), address(0));
        vm.expectRevert(WallEngineSolidity.ZeroAddress.selector);
        fresh.setGame(address(0));

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.NotOwner.selector, attacker));
        fresh.setGame(game);

        fresh.setGame(game);
        vm.expectRevert(WallEngineSolidity.GameAlreadySet.selector);
        fresh.setGame(attacker);
    }

    function test_RevertWhen_NotGamePaintsOrResets() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.NotGame.selector, attacker));
        engine.paint(0, 0, 0, 1, 1, hex"01", 1);

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.NotGame.selector, attacker));
        engine.resetWall(0);
    }

    function test_AdminInterfaceIdMatches() public view {
        // IWallEngineAdmin.setGame selector sanity check (used by Deploy.s.sol via cast)
        assertEq(IWallEngineAdmin.setGame.selector, bytes4(keccak256("setGame(address)")));
    }

    // ---------------------------------------------------------------------
    // Quote & paint
    // ---------------------------------------------------------------------

    function test_QuoteBlankWall() public view {
        (uint64 cost, uint32 empty, uint32 own, uint32 enemy) =
            engine.quote(0, 0, 0, 2, 2, hex"01020304", 1);
        assertEq(cost, 4);
        assertEq(empty, 4);
        assertEq(own, 0);
        assertEq(enemy, 0);
    }

    function test_QuoteEmptyBytesSkipped() public view {
        (uint64 cost, uint32 empty, uint32 own, uint32 enemy) =
            engine.quote(0, 0, 0, 2, 2, hex"01000004", 1);
        assertEq(cost, 2);
        assertEq(empty, 2);
        assertEq(own, 0);
        assertEq(enemy, 0);
    }

    function test_PaintThenOverpaintCostsAndOwnership() public {
        (uint64 cost, uint32 empty, uint32 own, uint32 enemy) = _paint(0, 0, 0, 2, 2, hex"01020304", 1);
        _assertStats(cost, empty, own, enemy, 4, 4, 0, 0);
        assertEq(engine.controlShare(0, 1), 4);
        assertEq(engine.topCrew(0), 1);

        // Same crew repaints -> own cells cost 1 each.
        (cost, empty, own, enemy) = _paint(0, 0, 0, 2, 2, hex"05060708", 1);
        _assertStats(cost, empty, own, enemy, 4, 0, 4, 0);
        assertEq(engine.controlShare(0, 1), 4);

        // Crew 2 covers the same block -> all enemy cells cost 2 each.
        (cost, empty, own, enemy) = _paint(0, 0, 0, 2, 2, hex"09090909", 2);
        _assertStats(cost, empty, own, enemy, 8, 0, 0, 4);
        assertEq(engine.controlShare(0, 1), 0);
        assertEq(engine.controlShare(0, 2), 4);
        assertEq(engine.topCrew(0), 2);
    }

    function test_PaintAcrossWordBoundary() public {
        (uint64 cost, uint32 empty, uint32 own, uint32 enemy) = _paint(2, 14, 3, 4, 1, hex"01020304", 7);
        _assertStats(cost, empty, own, enemy, 4, 4, 0, 0);
        assertEq(engine.controlShare(2, 7), 4);

        uint256[] memory words = engine.wallWords(2);
        for (uint256 i = 0; i < words.length; ++i) {
            if (i == 6 || i == 7) {
                assertGt(words[i], 0, "expected populated word");
            } else {
                assertEq(words[i], 0, "expected empty word");
            }
        }
    }

    function test_TopCrewTieBreaksToSmallerId() public {
        _paint(1, 0, 0, 2, 1, hex"0102", 9);
        _paint(1, 4, 4, 2, 1, hex"0304", 4);
        assertEq(engine.controlShare(1, 9), 2);
        assertEq(engine.controlShare(1, 4), 2);
        assertEq(engine.topCrew(1), 4);
    }

    function test_TopCrewCountsOnlyCurrentOwner() public {
        _paint(3, 0, 0, 3, 1, hex"010203", 5);
        _paint(3, 0, 0, 1, 1, hex"08", 6);
        assertEq(engine.controlShare(3, 5), 2);
        assertEq(engine.controlShare(3, 6), 1);
        assertEq(engine.topCrew(3), 5);
    }

    function test_BlankWallTopCrewIsZero() public view {
        assertEq(engine.topCrew(0), 0);
    }

    function test_ResetWallClearsState() public {
        _paint(0, 0, 0, 2, 2, hex"01020304", 1);
        assertEq(engine.controlShare(0, 1), 4);

        vm.prank(game);
        engine.resetWall(0);

        assertEq(engine.controlShare(0, 1), 0);
        assertEq(engine.topCrew(0), 0);
        uint256[] memory words = engine.wallWords(0);
        for (uint256 i = 0; i < words.length; ++i) assertEq(words[i], 0);
    }

    function test_ValidationErrors() public {
        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.InvalidWall.selector, 8));
        engine.quote(8, 0, 0, 1, 1, hex"01", 1);

        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.InvalidCrew.selector, 0));
        engine.quote(0, 0, 0, 1, 1, hex"01", 0);

        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.InvalidCrew.selector, 4096));
        engine.quote(0, 0, 0, 1, 1, hex"01", 4096);

        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.InvalidTemplate.selector, 9, 1, 1, 0));
        engine.quote(0, 0, 0, 9, 1, hex"010203040506070809", 1);

        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.InvalidTemplate.selector, 2, 2, 4, 3));
        engine.quote(0, 0, 0, 2, 2, hex"010203", 1);

        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.OutOfBounds.selector, 31, 0, 2, 1));
        engine.quote(0, 31, 0, 2, 1, hex"0102", 1);

        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.InvalidColor.selector, 17));
        engine.quote(0, 0, 0, 1, 1, hex"11", 1);

        vm.prank(game);
        vm.expectRevert(abi.encodeWithSelector(WallEngineSolidity.InvalidTemplate.selector, 2, 2, 4, 3));
        engine.paint(0, 0, 0, 2, 2, hex"010203", 1);
    }

    function test_RenderSvgContainsPaintedColour() public {
        _paint(0, 0, 0, 2, 1, hex"0101", 3);
        string memory svg = engine.renderSvg(0);
        assertTrue(bytes(svg).length > 100);
        // colour byte 1 -> palette index 0 -> #111111
        assertTrue(_contains(svg, 'fill="#111111"'));
        assertTrue(_contains(svg, "</svg>"));
    }

    function test_RenderSvgBlankWallHasOnlyBackgroundRect() public {
        string memory svg = engine.renderSvg(0);
        assertTrue(_contains(svg, 'fill="#0b0b0f"'));
        assertTrue(!_contains(svg, '<rect x="'));
    }

    function _contains(string memory haystack, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(haystack);
        bytes memory n = bytes(needle);
        if (n.length > h.length) return false;
        for (uint256 i = 0; i <= h.length - n.length; ++i) {
            bool ok = true;
            for (uint256 j = 0; j < n.length; ++j) {
                if (h[i + j] != n[j]) {
                    ok = false;
                    break;
                }
            }
            if (ok) return true;
        }
        return false;
    }

    // ---------------------------------------------------------------------
    // Fuzz: quote == paint accounting, pack/unpack consistency
    // ---------------------------------------------------------------------

    function testFuzz_QuoteMatchesPaint(uint8 wallId, uint32 x, uint32 y, uint8 crewA, uint8 crewB) public {
        wallId = uint8(bound(wallId, 0, 7));
        uint32 w = 3;
        uint32 h = 4;
        x = uint32(bound(x, 0, 32 - w));
        y = uint32(bound(y, 0, 32 - h));
        crewA = uint8(bound(crewA, 1, 255));
        crewB = uint8(bound(crewB, 1, 255));
        bytes memory data = new bytes(uint256(w) * h);
        for (uint256 i = 0; i < data.length; ++i) {
            data[i] = bytes1(uint8(uint256(keccak256(abi.encode(i, x, y, crewA))) % 17)); // 0..16
        }

        (uint64 qCost, uint32 qEmpty, uint32 qOwn, uint32 qEnemy) = engine.quote(wallId, x, y, w, h, data, crewA);

        vm.prank(game);
        (uint64 pCost, uint32 pEmpty, uint32 pOwn, uint32 pEnemy) = engine.paint(wallId, x, y, w, h, data, crewA);

        assertEq(pCost, qCost);
        assertEq(pEmpty, qEmpty);
        assertEq(pOwn, qOwn);
        assertEq(pEnemy, qEnemy);
        uint32 cells = qEmpty + qOwn + qEnemy;
        assertEq(qCost, uint64(qEmpty) + uint64(qOwn) + 2 * uint64(qEnemy));
        assertEq(engine.controlShare(wallId, crewA), qEmpty + qOwn);

        // Second spray from crewB over the same footprint: every cell is now owned (own or enemy of B).
        (uint64 q2Cost, uint32 q2Empty, uint32 q2Own, uint32 q2Enemy) =
            engine.quote(wallId, x, y, w, h, data, crewB);
        assertEq(q2Empty, 0);
        assertEq(q2Cost, uint64(q2Own) + 2 * uint64(q2Enemy));
        vm.prank(game);
        (uint64 p2Cost, uint32 p2Empty, uint32 p2Own, uint32 p2Enemy) = engine.paint(wallId, x, y, w, h, data, crewB);
        assertEq(p2Cost, q2Cost);
        assertEq(p2Empty, 0);
        assertEq(p2Own, q2Own);
        assertEq(p2Enemy, q2Enemy);
        assertEq(engine.controlShare(wallId, crewB), q2Own + q2Enemy);
        assertLe(cells, 64);
    }
}
