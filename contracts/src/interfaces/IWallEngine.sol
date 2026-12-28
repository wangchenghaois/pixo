// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IWallEngine
/// @notice Interface of the PIXO Stylus (Rust) wall engine.
/// @dev Method names and types mirror the camelCase ABI exported by the Stylus contract.
interface IWallEngine {
    /// @notice Address of the only contract allowed to mutate walls (`PixoGame`).
    function game() external view returns (address);

    /// @notice Price a spray without mutating state.
    /// @return cost Paint credits required.
    /// @return empty Number of non-empty template cells landing on blank cells.
    /// @return own Number of cells landing on cells owned by `crewId`.
    /// @return enemy Number of cells landing on cells owned by another crew.
    function quote(
        uint256 wallId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint32 crewId
    ) external view returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy);

    /// @notice Apply a spray. Restricted to `PixoGame` on the real engine.
    function paint(
        uint256 wallId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint32 crewId
    ) external returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy);

    /// @notice Clear a wall for a new season. Restricted to `PixoGame` on the real engine.
    function resetWall(uint256 wallId) external;

    /// @notice Number of cells on `wallId` currently owned by `crewId`.
    function controlShare(uint256 wallId, uint32 crewId) external view returns (uint32);

    /// @notice Crew with the most cells on `wallId` (ties -> smaller crew id, 0 if blank).
    function topCrew(uint256 wallId) external view returns (uint32);

    /// @notice All 64 packed words of a wall.
    function wallWords(uint256 wallId) external view returns (uint256[] memory);

    /// @notice Fully on-chain SVG rendering of a wall.
    function renderSvg(uint256 wallId) external view returns (string memory);
}
