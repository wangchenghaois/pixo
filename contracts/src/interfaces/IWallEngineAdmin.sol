// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice One-time admin entry point exposed by the Stylus WallEngine and the test MockWallEngine.
interface IWallEngineAdmin {
    /// @notice Bind the PixoGame contract. On the real engine only the stored owner may call this once.
    function setGame(address game) external;
}
