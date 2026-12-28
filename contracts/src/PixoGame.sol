// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IWallEngine} from "./interfaces/IWallEngine.sol";
import {PaintShop} from "./PaintShop.sol";
import {CrewRegistry} from "./CrewRegistry.sol";
import {TemplateRegistry} from "./TemplateRegistry.sol";
import {SeasonManager} from "./SeasonManager.sol";

/// @title PixoGame
/// @notice Orchestrates a spray: validates crew/template/season, charges paint credits,
///         pays template royalties in USDG, calls the Stylus wall engine, records contributions
///         and emits the indexed `StrokePainted` event.
contract PixoGame is Ownable, Pausable, ReentrancyGuard {
    uint256 public constant WALL_COUNT = 8;

    IWallEngine public immutable wallEngine;
    PaintShop public immutable paintShop;
    CrewRegistry public immutable crewRegistry;
    TemplateRegistry public immutable templateRegistry;
    SeasonManager public immutable seasonManager;

    event StrokePainted(
        address indexed painter,
        uint32 indexed crewId,
        uint8 indexed wallId,
        uint256 templateId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        uint64 cost,
        uint32 empty,
        uint32 own,
        uint32 enemy
    );
    event SeasonStartedWithReset(uint256 indexed seasonId, uint64 startAt, uint64 endAt);

    error ZeroAddress();
    error InvalidWall(uint8 wallId);
    error NotInCrew(address account);
    error NoActiveSeason();
    error TemplateNotApproved(uint256 templateId);
    error EmptyStroke();
    error QuoteMismatch(uint64 quoted, uint64 actual);

    constructor(
        address wallEngine_,
        address paintShop_,
        address crewRegistry_,
        address templateRegistry_,
        address seasonManager_
    ) Ownable(msg.sender) {
        if (
            wallEngine_ == address(0) || paintShop_ == address(0) || crewRegistry_ == address(0)
                || templateRegistry_ == address(0) || seasonManager_ == address(0)
        ) revert ZeroAddress();

        wallEngine = IWallEngine(wallEngine_);
        paintShop = PaintShop(paintShop_);
        crewRegistry = CrewRegistry(crewRegistry_);
        templateRegistry = TemplateRegistry(templateRegistry_);
        seasonManager = SeasonManager(seasonManager_);
    }

    // ---------------------------------------------------------------------
    // Owner controls
    // ---------------------------------------------------------------------

    /// @notice Start a new season and wipe every wall for a fresh battle.
    /// @dev SeasonManager only accepts `startSeason` from this contract, so seasons and wall
    ///      resets always happen atomically together.
    function startSeason(uint64 duration) external onlyOwner returns (uint256 seasonId) {
        seasonId = seasonManager.startSeason(duration);
        for (uint256 i = 0; i < WALL_COUNT; ++i) {
            wallEngine.resetWall(i);
        }
        SeasonManager.Season memory s = _season(seasonId);
        emit SeasonStartedWithReset(seasonId, s.startAt, s.endAt);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ---------------------------------------------------------------------
    // Reads
    // ---------------------------------------------------------------------

    /// @notice Convenience quote for a painter, template and position.
    function quotePaint(
        uint8 wallId,
        uint256 templateId,
        uint32 x,
        uint32 y,
        address painter
    ) external view returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy, uint32 crewId) {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        crewId = crewRegistry.crewOf(painter);
        if (crewId == 0) revert NotInCrew(painter);
        TemplateRegistry.Template memory t = templateRegistry.getTemplate(templateId);
        if (!t.approved) revert TemplateNotApproved(templateId);
        (cost, empty, own, enemy) =
            wallEngine.quote(wallId, x, y, t.width, t.height, t.data, crewId);
    }

    // ---------------------------------------------------------------------
    // Paint
    // ---------------------------------------------------------------------

    /// @notice Spray an approved template onto a wall at cell position (x, y).
    /// @dev Caller must be in a crew, an active season must be running, and the caller must
    ///      hold enough paint credits. Templates with a non-zero royalty require a USDG
    ///      allowance to TemplateRegistry (in addition to any PaintShop allowance).
    function paint(uint8 wallId, uint256 templateId, uint32 x, uint32 y)
        external
        nonReentrant
        whenNotPaused
        returns (uint64 cost)
    {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);

        uint32 crewId = crewRegistry.crewOf(msg.sender);
        if (crewId == 0) revert NotInCrew(msg.sender);

        uint256 seasonId = seasonManager.activeSeasonId();
        if (seasonId == 0) revert NoActiveSeason();

        TemplateRegistry.Template memory t = templateRegistry.getTemplate(templateId);
        if (!t.approved) revert TemplateNotApproved(templateId);

        (uint64 quotedCost, uint32 empty, uint32 own, uint32 enemy) =
            wallEngine.quote(wallId, x, y, t.width, t.height, t.data, crewId);
        if (quotedCost == 0) revert EmptyStroke();

        // 1. Charge paint credits (no external token transfer; accounting only).
        paintShop.spendPaint(msg.sender, quotedCost);
        // 2. Collect template royalty in USDG (if any) and bump usage.
        templateRegistry.useTemplate(msg.sender, templateId);
        // 3. Mutate wall state in the Stylus engine.
        (uint64 actualCost, uint32 actualEmpty, uint32 actualOwn, uint32 actualEnemy) =
            wallEngine.paint(wallId, x, y, t.width, t.height, t.data, crewId);
        if (actualCost != quotedCost) revert QuoteMismatch(quotedCost, actualCost);

        // 4. Record contribution in the active season for prize distribution.
        uint32 cells = uint32(empty + own + enemy);
        seasonManager.recordContribution(crewId, msg.sender, cells);

        cost = actualCost;
        emit StrokePainted(
            msg.sender,
            crewId,
            wallId,
            templateId,
            x,
            y,
            t.width,
            t.height,
            actualCost,
            actualEmpty,
            actualOwn,
            actualEnemy
        );
    }

    function _season(uint256 seasonId) private view returns (SeasonManager.Season memory) {
        (uint64 startAt, uint64 endAt, bool settled) = seasonManager.seasons(seasonId);
        return SeasonManager.Season({startAt: startAt, endAt: endAt, settled: settled});
    }
}
