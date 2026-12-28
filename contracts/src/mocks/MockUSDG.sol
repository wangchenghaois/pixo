// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSDG
/// @notice Test-only 6-decimal stablecoin used on Arbitrum Sepolia / local devnets.
/// @dev On Arbitrum One, deploy scripts use the real Paxos USDG token instead.
contract MockUSDG is ERC20 {
    constructor() ERC20("Mock Global Dollar", "mUSDG") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Unrestricted mint for tests and testnet faucets.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
