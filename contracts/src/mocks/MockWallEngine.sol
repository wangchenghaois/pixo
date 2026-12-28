// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IWallEngine} from "../interfaces/IWallEngine.sol";

/// @title MockWallEngine
/// @notice TEST-ONLY simplified wall engine. It mimics the PIXO Stylus engine ABI closely
///         enough to test PixoGame / SeasonManager flows in Foundry without a Stylus VM.
/// @dev It is NOT a substitute for the real Stylus engine (see /stylus). Cost is simply
///      1 credit per non-empty template byte and every sprayed cell is owned by the crew.
///      Supported crew ids: 1..16.
contract MockWallEngine is IWallEngine {
    uint256 public constant MAX_MOCK_CREW = 16;

    address public game;
    mapping(uint256 => mapping(uint32 => uint32)) private _share;

    function setGame(address game_) external {
        game = game_;
    }

    function setShare(uint256 wallId, uint32 crewId, uint32 share) external {
        _share[wallId][crewId] = share;
    }

    function quote(
        uint256,
        uint32,
        uint32,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint32 crewId
    ) external pure override returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy) {
        require(width > 0 && height > 0 && width <= 8 && height <= 8, "BAD_DIM");
        require(data.length == uint256(width) * uint256(height), "BAD_LEN");
        require(crewId > 0 && crewId <= 4095, "BAD_CREW");
        for (uint256 i = 0; i < data.length; ++i) {
            if (data[i] != 0) {
                cost += 1;
                empty += 1;
            }
        }
        own = 0;
        enemy = 0;
    }

    function paint(
        uint256 wallId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint32 crewId
    ) external override returns (uint64 cost, uint32 empty, uint32 own, uint32 enemy) {
        require(wallId < 8, "BAD_WALL");
        require(x + width <= 32 && y + height <= 32, "OOB");
        (cost, empty, own, enemy) = this.quote(wallId, x, y, width, height, data, crewId);
        require(empty > 0, "EMPTY");
        _share[wallId][crewId] += empty;
    }

    function resetWall(uint256 wallId) external override {
        for (uint32 crewId = 1; crewId <= MAX_MOCK_CREW; ++crewId) {
            delete _share[wallId][crewId];
        }
    }

    function controlShare(uint256 wallId, uint32 crewId) external view override returns (uint32) {
        return _share[wallId][crewId];
    }

    function topCrew(uint256 wallId) external view override returns (uint32) {
        uint32 bestId = 0;
        uint32 bestShare = 0;
        for (uint32 crewId = 1; crewId <= MAX_MOCK_CREW; ++crewId) {
            uint32 share = _share[wallId][crewId];
            if (share > bestShare) {
                bestShare = share;
                bestId = crewId;
            }
        }
        return bestId;
    }

    function wallWords(uint256) external pure override returns (uint256[] memory words) {
        words = new uint256[](64);
    }

    function renderSvg(uint256) external pure override returns (string memory) {
        return "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>";
    }
}
