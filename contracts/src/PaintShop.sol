// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title PaintShop
/// @notice Non-transferable paint credits: daily free faucet + USDG paint packs.
/// @dev Paint credits are an internal accounting unit (not an ERC-20). USDG payments go
///      straight to the treasury; no user funds are held by this contract.
contract PaintShop is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice USDG has 6 decimals.
    uint256 public constant USDG_UNIT = 1e6;
    /// @notice Paint credits granted per 1 USDG.
    uint256 public constant CREDITS_PER_USDG = 1_000;
    /// @notice Minimum paint purchase: 0.1 USDG.
    uint256 public constant MIN_PURCHASE = 100_000;
    /// @notice Free paint credits per daily claim (enough for a handful of sprays).
    uint256 public constant DAILY_FAUCET = 100;
    /// @notice Seconds between daily faucet claims.
    uint256 public constant FAUCET_COOLDOWN = 1 days;

    IERC20 public immutable usdg;
    address public treasury;

    mapping(address => uint256) public paintBalance;
    mapping(address => uint256) public lastFaucetAt;
    mapping(address => bool) public isSpender;

    event PaintPurchased(address indexed buyer, uint256 usdgAmount, uint256 credits);
    event DailyPaintClaimed(address indexed user, uint256 credits, uint256 nextClaimAt);
    event PaintSpent(address indexed user, address indexed spender, uint256 credits);
    event PaintGranted(address indexed user, address indexed spender, uint256 credits);
    event TreasuryUpdated(address indexed oldTreasury, address indexed newTreasury);
    event SpenderUpdated(address indexed spender, bool allowed);

    error ZeroAddress();
    error PurchaseTooSmall(uint256 provided, uint256 minimum);
    error FaucetCooldown(uint256 nextClaimAt);
    error NotSpender(address caller);
    error InsufficientPaint(address user, uint256 available, uint256 required);
    error ZeroAmount();

    constructor(address usdg_, address treasury_) Ownable(msg.sender) {
        if (usdg_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        usdg = IERC20(usdg_);
        treasury = treasury_;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert ZeroAddress();
        emit TreasuryUpdated(treasury, newTreasury);
        treasury = newTreasury;
    }

    function setSpender(address spender, bool allowed) external onlyOwner {
        if (spender == address(0)) revert ZeroAddress();
        isSpender[spender] = allowed;
        emit SpenderUpdated(spender, allowed);
    }

    // ---------------------------------------------------------------------
    // Player actions
    // ---------------------------------------------------------------------

    /// @notice Credits received for a given USDG amount (6 decimals in, whole credits out).
    function quoteBuy(uint256 usdgAmount) public pure returns (uint256) {
        return (usdgAmount * CREDITS_PER_USDG) / USDG_UNIT;
    }

    /// @notice Buy paint credits with USDG. Caller must approve this contract for `usdgAmount`.
    function buyPaint(uint256 usdgAmount) external nonReentrant returns (uint256 credits) {
        if (usdgAmount < MIN_PURCHASE) revert PurchaseTooSmall(usdgAmount, MIN_PURCHASE);
        credits = quoteBuy(usdgAmount);
        if (credits == 0) revert PurchaseTooSmall(usdgAmount, MIN_PURCHASE);

        uint256 balanceBefore = usdg.balanceOf(treasury);
        usdg.safeTransferFrom(msg.sender, treasury, usdgAmount);
        // Guard against fee-on-transfer or non-standard tokens: treasury must receive the full amount.
        // When the treasury itself is the buyer the transfer is a no-op, so only check for other payers.
        if (treasury != msg.sender && usdg.balanceOf(treasury) - balanceBefore != usdgAmount) {
            revert PurchaseTooSmall(usdgAmount, MIN_PURCHASE);
        }

        paintBalance[msg.sender] += credits;
        emit PaintPurchased(msg.sender, usdgAmount, credits);
    }

    /// @notice Claim the free daily paint credits. Available immediately for first-time players.
    function claimDailyPaint() external returns (uint256 credits) {
        uint256 last = lastFaucetAt[msg.sender];
        if (last != 0 && block.timestamp < last + FAUCET_COOLDOWN) {
            revert FaucetCooldown(last + FAUCET_COOLDOWN);
        }
        credits = DAILY_FAUCET;
        lastFaucetAt[msg.sender] = block.timestamp;
        paintBalance[msg.sender] += credits;
        emit DailyPaintClaimed(msg.sender, credits, block.timestamp + FAUCET_COOLDOWN);
    }

    // ---------------------------------------------------------------------
    // Game / reward roles
    // ---------------------------------------------------------------------

    /// @notice Spend a player's paint credits. Only authorised spenders (e.g. PixoGame).
    function spendPaint(address user, uint256 amount) external {
        if (!isSpender[msg.sender]) revert NotSpender(msg.sender);
        if (amount == 0) revert ZeroAmount();
        uint256 available = paintBalance[user];
        if (available < amount) revert InsufficientPaint(user, available, amount);
        unchecked {
            paintBalance[user] = available - amount;
        }
        emit PaintSpent(user, msg.sender, amount);
    }

    /// @notice Grant paint credits (rewards, promotions). Owner or authorised spenders only.
    function grantPaint(address user, uint256 amount) external {
        if (!isSpender[msg.sender] && msg.sender != owner()) revert NotSpender(msg.sender);
        if (user == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        paintBalance[user] += amount;
        emit PaintGranted(user, msg.sender, amount);
    }
}
