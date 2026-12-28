// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IWallEngine} from "./interfaces/IWallEngine.sol";
import {CrewRegistry} from "./CrewRegistry.sol";

/// @title SeasonManager
/// @notice Seasons, USDG sponsor pools, contribution scores and pull-based prize claims.
/// @dev Flow:
///      1. PixoGame (owner) calls `startSeason(duration)` and resets all walls.
///      2. Sponsors call `sponsorPool(wallId, amount)` with USDG while a season is active.
///      3. PixoGame calls `recordContribution` after every successful spray.
///      4. After `endAt`, anyone calls `settleSeason(seasonId)` to freeze the winning crew per wall.
///      5. Members of the winning crew call `claimPrize`; each wall's pool is split pro-rata
///         by that member's contribution score within the winning crew.
contract SeasonManager is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant WALL_COUNT = 8;
    uint64 public constant MIN_DURATION = 1 hours;
    uint64 public constant MAX_DURATION = 30 days;

    struct Season {
        uint64 startAt;
        uint64 endAt;
        bool settled;
    }

    IWallEngine public immutable wallEngine;
    CrewRegistry public immutable crewRegistry;
    IERC20 public immutable usdg;

    /// @notice PixoGame contract (only address allowed to start seasons and record scores).
    address public game;

    uint256 public currentSeasonId;
    mapping(uint256 => Season) public seasons;

    /// @notice season => wall => total USDG sponsored.
    mapping(uint256 => mapping(uint256 => uint256)) public pools;
    /// @notice season => wall => winning crew id (0 = blank wall / no champion).
    mapping(uint256 => mapping(uint256 => uint32)) public championCrew;
    /// @notice season => wall => USDG reserved for the winning crew's members.
    mapping(uint256 => mapping(uint256 => uint256)) public championPool;
    /// @notice season => wall => pool swept by owner because the wall had no champion.
    mapping(uint256 => mapping(uint256 => bool)) public unallocatedSwept;

    /// @notice season => crew => member => contribution score (cells sprayed that season).
    mapping(uint256 => mapping(uint32 => mapping(address => uint256))) public contributionScore;
    /// @notice season => crew => total contribution score.
    mapping(uint256 => mapping(uint32 => uint256)) public totalScore;

    /// @notice season => wall => member => whether the prize was claimed.
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) public prizeClaimed;

    /// @notice USDG reserved for unclaimed champion prizes.
    uint256 public totalReserved;
    /// @notice Cumulative USDG paid out as prizes.
    uint256 public totalPrizesPaid;

    event GameUpdated(address indexed game);
    event SeasonStarted(uint256 indexed seasonId, uint64 startAt, uint64 endAt);
    event PoolSponsored(
        uint256 indexed seasonId,
        uint256 indexed wallId,
        address indexed sponsor,
        uint256 amount
    );
    event ContributionRecorded(
        uint256 indexed seasonId,
        uint32 indexed crewId,
        address indexed member,
        uint32 cells
    );
    event WallSettled(uint256 indexed seasonId, uint256 indexed wallId, uint32 championCrew, uint256 reservedPool);
    event SeasonSettled(uint256 indexed seasonId);
    event PrizeClaimed(
        uint256 indexed seasonId,
        uint256 indexed wallId,
        address indexed member,
        uint32 crewId,
        uint256 amount
    );
    event UnallocatedPoolSwept(
        uint256 indexed seasonId,
        uint256 indexed wallId,
        address indexed to,
        uint256 amount
    );

    error ZeroAddress();
    error NotGame(address caller);
    error GameAlreadySet();
    error InvalidDuration(uint64 duration);
    error PreviousSeasonUnsettled(uint256 seasonId);
    error NoActiveSeason();
    error SeasonNotFound(uint256 seasonId);
    error InvalidWall(uint256 wallId);
    error SeasonNotEnded(uint256 seasonId, uint64 endAt);
    error SeasonAlreadySettled(uint256 seasonId);
    error ZeroAmount();
    error InvalidContribution();
    error NoChampion(uint256 seasonId, uint256 wallId);
    error AlreadyClaimed(uint256 seasonId, uint256 wallId, address member);
    error NoContribution(uint256 seasonId, uint256 wallId, address member);
    error NothingToClaim();
    error PoolIsAllocated(uint256 seasonId, uint256 wallId);
    error NoPoolToSweep(uint256 seasonId, uint256 wallId);

    constructor(address wallEngine_, address crewRegistry_, address usdg_) Ownable(msg.sender) {
        if (wallEngine_ == address(0) || crewRegistry_ == address(0) || usdg_ == address(0)) {
            revert ZeroAddress();
        }
        wallEngine = IWallEngine(wallEngine_);
        crewRegistry = CrewRegistry(crewRegistry_);
        usdg = IERC20(usdg_);
    }

    modifier onlyGame() {
        if (msg.sender != game) revert NotGame(msg.sender);
        _;
    }

    // ---------------------------------------------------------------------
    // Admin / wiring
    // ---------------------------------------------------------------------

    function setGame(address game_) external onlyOwner {
        if (game_ == address(0)) revert ZeroAddress();
        if (game != address(0)) revert GameAlreadySet();
        game = game_;
        emit GameUpdated(game_);
    }

    // ---------------------------------------------------------------------
    // Season lifecycle
    // ---------------------------------------------------------------------

    /// @notice Start a new season. Only callable by PixoGame, which also resets all walls.
    function startSeason(uint64 duration) external onlyGame returns (uint256 seasonId) {
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration(duration);

        uint256 previous = currentSeasonId;
        if (previous != 0 && !seasons[previous].settled) revert PreviousSeasonUnsettled(previous);

        seasonId = previous + 1;
        uint64 startAt = uint64(block.timestamp);
        uint64 endAt = startAt + duration;
        seasons[seasonId] = Season({startAt: startAt, endAt: endAt, settled: false});
        currentSeasonId = seasonId;

        emit SeasonStarted(seasonId, startAt, endAt);
    }

    /// @notice Sponsor a district wall's prize pool for the active season.
    function sponsorPool(uint256 wallId, uint256 amount) external nonReentrant {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        if (amount == 0) revert ZeroAmount();
        uint256 seasonId = activeSeasonId();
        if (seasonId == 0) revert NoActiveSeason();

        pools[seasonId][wallId] += amount;
        usdg.safeTransferFrom(msg.sender, address(this), amount);
        emit PoolSponsored(seasonId, wallId, msg.sender, amount);
    }

    /// @notice Record cells sprayed by a crew member in the active season. Only PixoGame.
    function recordContribution(uint32 crewId, address member, uint32 cells) external onlyGame {
        if (crewId == 0 || member == address(0) || cells == 0) revert InvalidContribution();
        uint256 seasonId = activeSeasonId();
        if (seasonId == 0) revert NoActiveSeason();

        contributionScore[seasonId][crewId][member] += cells;
        totalScore[seasonId][crewId] += cells;
        emit ContributionRecorded(seasonId, crewId, member, cells);
    }

    /// @notice Freeze the champion crew of every wall after the season ends.
    function settleSeason(uint256 seasonId) external nonReentrant {
        Season storage s = seasons[seasonId];
        if (s.startAt == 0) revert SeasonNotFound(seasonId);
        if (block.timestamp < s.endAt) revert SeasonNotEnded(seasonId, s.endAt);
        if (s.settled) revert SeasonAlreadySettled(seasonId);

        // Mark settled before external calls (checks-effects-interactions).
        s.settled = true;

        for (uint256 wallId = 0; wallId < WALL_COUNT; ++wallId) {
            uint32 crewId = wallEngine.topCrew(wallId);
            championCrew[seasonId][wallId] = crewId;

            uint256 pool = pools[seasonId][wallId];
            if (crewId != 0 && pool > 0) {
                championPool[seasonId][wallId] = pool;
                totalReserved += pool;
            }
            emit WallSettled(seasonId, wallId, crewId, pool);
        }
        emit SeasonSettled(seasonId);
    }

    /// @notice Members of the winning crew claim their pro-rata share of a wall's USDG pool.
    function claimPrize(uint256 seasonId, uint256 wallId) external nonReentrant returns (uint256 amount) {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        Season storage s = seasons[seasonId];
        if (s.startAt == 0) revert SeasonNotFound(seasonId);
        if (!s.settled) revert SeasonNotEnded(seasonId, s.endAt);
        if (prizeClaimed[seasonId][wallId][msg.sender]) revert AlreadyClaimed(seasonId, wallId, msg.sender);

        uint32 crewId = championCrew[seasonId][wallId];
        if (crewId == 0) revert NoChampion(seasonId, wallId);

        uint256 score = contributionScore[seasonId][crewId][msg.sender];
        uint256 total = totalScore[seasonId][crewId];
        if (score == 0 || total == 0) revert NoContribution(seasonId, wallId, msg.sender);

        uint256 pool = championPool[seasonId][wallId];
        amount = (pool * score) / total;
        if (amount == 0) revert NothingToClaim();

        prizeClaimed[seasonId][wallId][msg.sender] = true;
        totalReserved -= amount;
        totalPrizesPaid += amount;

        usdg.safeTransfer(msg.sender, amount);
        emit PrizeClaimed(seasonId, wallId, msg.sender, crewId, amount);
    }

    /// @notice Owner may recover a settled pool whose wall had no champion (blank wall).
    function sweepUnallocated(uint256 seasonId, uint256 wallId, address to) external onlyOwner nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        Season storage s = seasons[seasonId];
        if (s.startAt == 0) revert SeasonNotFound(seasonId);
        if (!s.settled) revert SeasonNotEnded(seasonId, s.endAt);
        if (championCrew[seasonId][wallId] != 0) revert PoolIsAllocated(seasonId, wallId);
        if (unallocatedSwept[seasonId][wallId]) revert NoPoolToSweep(seasonId, wallId);

        uint256 amount = pools[seasonId][wallId];
        if (amount == 0) revert NoPoolToSweep(seasonId, wallId);

        unallocatedSwept[seasonId][wallId] = true;
        usdg.safeTransfer(to, amount);
        emit UnallocatedPoolSwept(seasonId, wallId, to, amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Id of the currently active season, or 0 if none is running.
    function activeSeasonId() public view returns (uint256) {
        uint256 id = currentSeasonId;
        if (id == 0) return 0;
        Season storage s = seasons[id];
        if (s.settled || block.timestamp < s.startAt || block.timestamp >= s.endAt) return 0;
        return id;
    }

    /// @notice Prize a member could claim right now for a given wall (0 if none).
    function claimablePrize(uint256 seasonId, uint256 wallId, address member) external view returns (uint256) {
        Season storage s = seasons[seasonId];
        if (s.startAt == 0 || !s.settled) return 0;
        if (prizeClaimed[seasonId][wallId][member]) return 0;

        uint32 crewId = championCrew[seasonId][wallId];
        if (crewId == 0) return 0;

        uint256 total = totalScore[seasonId][crewId];
        if (total == 0) return 0;
        uint256 score = contributionScore[seasonId][crewId][member];
        if (score == 0) return 0;

        return (championPool[seasonId][wallId] * score) / total;
    }

    /// @notice Number of seasons started so far.
    function seasonCount() external view returns (uint256) {
        return currentSeasonId;
    }
}
