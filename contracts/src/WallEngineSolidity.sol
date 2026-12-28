// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IWallEngine} from "./interfaces/IWallEngine.sol";

/// @title WallEngineSolidity
/// @notice EVM fallback implementation of the Stylus `WallEngine`, with the same ABI, cell packing,
///         pricing rules and tie-breaking.
/// @dev Why this exists: on 2026-10-02 the Arbitrum Security Council paused new Stylus activations
///      on Arbitrum One / Nova, and Arbitrum Sepolia followed. Until Stylus activation is enabled
///      again, PIXO deploys this 1:1 Solidity engine so the game can go live on Arbitrum today.
///      The Rust/Stylus engine in `/stylus` remains the intended production engine and can be
///      swapped in by deploying it and calling `setGame` on a fresh PixoGame.
contract WallEngineSolidity is IWallEngine {
    using Strings for uint256;

    uint256 public constant WALL_COUNT = 8;
    uint256 public constant WALL_SIZE = 32;
    uint32 public constant MAX_TEMPLATE_DIM = 8;
    uint32 public constant MAX_CREW_ID = 4095;
    uint256 public constant WORDS_PER_WALL = 64;

    uint64 public constant COST_EMPTY = 1;
    uint64 public constant COST_OWN = 1;
    uint64 public constant COST_ENEMY = 2;

    /// @notice One-time admin allowed to bind the PixoGame contract via `setGame`.
    address public immutable owner;
    /// @notice PixoGame contract; zero until `setGame` is called.
    address public override game;

    /// @dev flat storage: wallId * 64 + wordIndex. Each word packs 16 cells (16 bits each).
    uint256[WALL_COUNT * WORDS_PER_WALL] private _walls;

    event Painted(
        uint256 indexed wallId,
        uint32 indexed crewId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        uint64 cost,
        uint32 empty,
        uint32 own,
        uint32 enemy
    );
    event WallReset(uint256 indexed wallId);
    event GameUpdated(address indexed game);

    error ZeroAddress();
    error NotOwner(address caller);
    error GameAlreadySet();
    error NotGame(address caller);
    error InvalidWall(uint256 id);
    error InvalidCrew(uint32 id);
    error InvalidTemplate(uint32 width, uint32 height, uint32 expected, uint32 actual);
    error OutOfBounds(uint32 x, uint32 y, uint32 width, uint32 height);
    error InvalidColor(uint8 value);

    constructor(address owner_) {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
    }

    modifier onlyGame() {
        if (msg.sender != game) revert NotGame(msg.sender);
        _;
    }

    /// @notice Bind the PixoGame contract exactly once. Callable only by `owner`.
    function setGame(address game_) external {
        if (msg.sender != owner) revert NotOwner(msg.sender);
        if (game_ == address(0)) revert ZeroAddress();
        if (game != address(0)) revert GameAlreadySet();
        game = game_;
        emit GameUpdated(game_);
    }

    /// @inheritdoc IWallEngine
    function quote(
        uint256 wallId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint32 crewId
    ) external view override returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy) {
        _validate(wallId, x, y, width, height, data, crewId);
        uint256 base = wallId * WORDS_PER_WALL;
        for (uint32 ty = 0; ty < height; ++ty) {
            uint256 row = uint256(y + ty);
            for (uint32 cx = 0; cx < width; ++cx) {
                uint8 b = uint8(data[uint256(ty) * width + cx]);
                if (b == 0) continue;
                uint16 cell = _cellAt(base, row, uint256(x + cx));
                if (cell == 0) {
                    unchecked {
                        empty += 1;
                        cost += COST_EMPTY;
                    }
                } else if (uint32(cell >> 4) == crewId) {
                    unchecked {
                        own += 1;
                        cost += COST_OWN;
                    }
                } else {
                    unchecked {
                        enemy += 1;
                        cost += COST_ENEMY;
                    }
                }
            }
        }
    }

    /// @inheritdoc IWallEngine
    function paint(
        uint256 wallId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint32 crewId
    ) external override onlyGame returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy) {
        _validate(wallId, x, y, width, height, data, crewId);
        uint256 base = wallId * WORDS_PER_WALL;

        for (uint32 ty = 0; ty < height; ++ty) {
            uint256 row = uint256(y + ty);
            uint256 wFirst = uint256(x) / 16;
            uint256 wLast = (uint256(x) + width - 1) / 16;
            uint256 nWords = wLast - wFirst + 1; // 1 or 2 because width <= 8
            uint256[2] memory words;
            bool[2] memory changed;

            for (uint256 i = 0; i < nWords; ++i) {
                words[i] = _walls[base + row * 2 + wFirst + i];
            }

            for (uint32 cx = 0; cx < width; ++cx) {
                uint8 b = uint8(data[uint256(ty) * width + cx]);
                if (b == 0) continue;
                uint256 gx = uint256(x + cx);
                uint256 wi = gx / 16 - wFirst;
                uint256 shift = (gx % 16) * 16;
                uint16 oldCell = uint16((words[wi] >> shift) & 0xFFFF);

                if (oldCell == 0) {
                    unchecked {
                        empty += 1;
                        cost += COST_EMPTY;
                    }
                } else if (uint32(oldCell >> 4) == crewId) {
                    unchecked {
                        own += 1;
                        cost += COST_OWN;
                    }
                } else {
                    unchecked {
                        enemy += 1;
                        cost += COST_ENEMY;
                    }
                }

                uint16 newCell = uint16(uint32(crewId) * 16 + uint32(b - 1));
                if (newCell != oldCell) {
                    uint256 mask = uint256(0xFFFF) << shift;
                    words[wi] = (words[wi] & ~mask) | (uint256(newCell) << shift);
                    changed[wi] = true;
                }
            }

            for (uint256 i = 0; i < nWords; ++i) {
                if (changed[i]) {
                    _walls[base + row * 2 + wFirst + i] = words[i];
                }
            }
        }

        emit Painted(wallId, crewId, x, y, width, height, cost, empty, own, enemy);
    }

    /// @inheritdoc IWallEngine
    function resetWall(uint256 wallId) external override onlyGame {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        uint256 base = wallId * WORDS_PER_WALL;
        for (uint256 w = 0; w < WORDS_PER_WALL; ++w) {
            if (_walls[base + w] != 0) {
                _walls[base + w] = 0;
            }
        }
        emit WallReset(wallId);
    }

    /// @inheritdoc IWallEngine
    function controlShare(uint256 wallId, uint32 crewId) external view override returns (uint32 count) {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        if (crewId == 0 || crewId > MAX_CREW_ID) revert InvalidCrew(crewId);
        uint256 base = wallId * WORDS_PER_WALL;
        for (uint256 w = 0; w < WORDS_PER_WALL; ++w) {
            uint256 word = _walls[base + w];
            for (uint256 i = 0; i < 16; ++i) {
                uint16 cell = uint16((word >> (i * 16)) & 0xFFFF);
                if (cell != 0 && uint32(cell >> 4) == crewId) {
                    unchecked {
                        count += 1;
                    }
                }
            }
        }
    }

    /// @inheritdoc IWallEngine
    function topCrew(uint256 wallId) external view override returns (uint32) {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        uint32[] memory ids = new uint32[](1024);
        uint32[] memory counts = new uint32[](1024);
        uint256 distinct = 0;
        uint256 base = wallId * WORDS_PER_WALL;

        for (uint256 w = 0; w < WORDS_PER_WALL; ++w) {
            uint256 word = _walls[base + w];
            for (uint256 i = 0; i < 16; ++i) {
                uint16 cell = uint16((word >> (i * 16)) & 0xFFFF);
                if (cell == 0) continue;
                uint32 o = uint32(cell >> 4);
                bool found = false;
                for (uint256 k = 0; k < distinct; ++k) {
                    if (ids[k] == o) {
                        unchecked {
                            counts[k] += 1;
                        }
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    ids[distinct] = o;
                    counts[distinct] = 1;
                    unchecked {
                        distinct += 1;
                    }
                }
            }
        }

        uint32 bestId = 0;
        uint32 bestCount = 0;
        for (uint256 k = 0; k < distinct; ++k) {
            if (counts[k] > bestCount || (counts[k] == bestCount && (bestId == 0 || ids[k] < bestId))) {
                bestId = ids[k];
                bestCount = counts[k];
            }
        }
        return bestId;
    }

    /// @inheritdoc IWallEngine
    function wallWords(uint256 wallId) external view override returns (uint256[] memory words) {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        words = new uint256[](WORDS_PER_WALL);
        uint256 base = wallId * WORDS_PER_WALL;
        for (uint256 i = 0; i < WORDS_PER_WALL; ++i) {
            words[i] = _walls[base + i];
        }
    }

    /// @inheritdoc IWallEngine
    /// @dev Renders one rect per painted cell. Cheap enough for view calls; the Stylus engine
    ///      additionally run-length-encodes the rects.
    function renderSvg(uint256 wallId) external view override returns (string memory) {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        string memory svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges"><rect width="32" height="32" fill="#0b0b0f"/>';
        uint256 base = wallId * WORDS_PER_WALL;
        for (uint256 row = 0; row < 32; ++row) {
            uint256 word0 = _walls[base + row * 2];
            uint256 word1 = _walls[base + row * 2 + 1];
            for (uint256 col = 0; col < 32; ++col) {
                uint16 cell = col < 16
                    ? uint16((word0 >> (col * 16)) & 0xFFFF)
                    : uint16((word1 >> ((col - 16) * 16)) & 0xFFFF);
                if (cell == 0) continue;
                svg = string.concat(
                    svg,
                    '<rect x="',
                    col.toString(),
                    '" y="',
                    row.toString(),
                    '" width="1" height="1" fill="',
                    _palette(uint8(cell & 0x0F)),
                    '"/>'
                );
            }
        }
        return string.concat(svg, "</svg>");
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _validate(
        uint256 wallId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint32 crewId
    ) private pure {
        if (wallId >= WALL_COUNT) revert InvalidWall(wallId);
        if (crewId == 0 || crewId > MAX_CREW_ID) revert InvalidCrew(crewId);
        if (width == 0 || height == 0 || width > MAX_TEMPLATE_DIM || height > MAX_TEMPLATE_DIM) {
            revert InvalidTemplate(width, height, 1, 0);
        }
        if (uint256(x) + width > WALL_SIZE || uint256(y) + height > WALL_SIZE) {
            revert OutOfBounds(x, y, width, height);
        }
        uint32 expected = width * height;
        if (data.length != expected) {
            revert InvalidTemplate(width, height, expected, uint32(data.length));
        }
        for (uint256 i = 0; i < data.length; ++i) {
            uint8 b = uint8(data[i]);
            if (b > 16) revert InvalidColor(b);
        }
    }

    function _cellAt(uint256 base, uint256 row, uint256 col) private view returns (uint16) {
        uint256 word = _walls[base + row * 2 + col / 16];
        return uint16((word >> ((col % 16) * 16)) & 0xFFFF);
    }

    function _palette(uint8 index) private pure returns (string memory) {
        if (index == 0) return "#111111";
        if (index == 1) return "#f5f0e6";
        if (index == 2) return "#ff3b30";
        if (index == 3) return "#ffcc00";
        if (index == 4) return "#ff8a00";
        if (index == 5) return "#34c759";
        if (index == 6) return "#00c7be";
        if (index == 7) return "#30b0c7";
        if (index == 8) return "#007aff";
        if (index == 9) return "#5856d6";
        if (index == 10) return "#af52de";
        if (index == 11) return "#ff2d55";
        if (index == 12) return "#a2845e";
        if (index == 13) return "#8e8e93";
        if (index == 14) return "#d4d4d4";
        return "#1f3a93";
    }
}
