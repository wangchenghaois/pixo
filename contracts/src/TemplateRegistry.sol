// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TemplateRegistry
/// @notice Stencil templates (ERC-721) with per-use USDG royalties.
/// @dev Template bytes: one byte per cell, 0 = leave untouched, 1..16 = colour index + 1.
///      Only approved templates can be used by PixoGame. Royalties accumulate in this contract
///      as pull-payments so a reverting creator can never block gameplay.
contract TemplateRegistry is ERC721, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint32 public constant MAX_DIM = 8;
    uint256 public constant MAX_ROYALTY = 10e6; // 10 USDG per use (6 decimals)

    struct Template {
        address creator;
        uint32 width;
        uint32 height;
        bytes data;
        uint256 royaltyPerUse;
        bool approved;
        bool builtin;
        uint64 uses;
    }

    IERC20 public immutable usdg;
    address public game;

    uint256 public nextTemplateId = 1;
    mapping(uint256 => Template) private _templates;

    /// @notice USDG accrued to each creator, claimable via `claimRoyalty`.
    mapping(address => uint256) public claimableRoyalties;
    uint256 public totalClaimable;

    event TemplateCreated(
        uint256 indexed tokenId,
        address indexed creator,
        uint32 width,
        uint32 height,
        uint256 royaltyPerUse,
        bool builtin
    );
    event TemplateApprovalUpdated(uint256 indexed tokenId, bool approved);
    event TemplateRoyaltyUpdated(uint256 indexed tokenId, uint256 royaltyPerUse);
    event TemplateUsed(uint256 indexed tokenId, address indexed user, uint256 royaltyPaid, uint64 uses);
    event RoyaltyClaimed(address indexed creator, uint256 amount);
    event GameUpdated(address indexed game);

    error ZeroAddress();
    error InvalidDimensions(uint32 width, uint32 height);
    error DataLengthMismatch(uint32 expected, uint256 actual);
    error EmptyTemplate();
    error InvalidColor(uint8 value);
    error RoyaltyTooHigh(uint256 royaltyPerUse, uint256 maxRoyalty);
    error TemplateNotFound(uint256 tokenId);
    error TemplateNotApproved(uint256 tokenId);
    error NotGame(address caller);
    error NotCreator(address caller, address creator);
    error GameAlreadySet();
    error NothingToClaim();

    constructor(address usdg_) ERC721("PIXO Templates", "PIXO") Ownable(msg.sender) {
        if (usdg_ == address(0)) revert ZeroAddress();
        usdg = IERC20(usdg_);
    }

    modifier onlyGame() {
        if (msg.sender != game) revert NotGame(msg.sender);
        _;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice One-time wiring of the PixoGame contract.
    function setGame(address game_) external onlyOwner {
        if (game_ == address(0)) revert ZeroAddress();
        if (game != address(0)) revert GameAlreadySet();
        game = game_;
        emit GameUpdated(game_);
    }

    /// @notice Moderation: only approved templates can be sprayed.
    function setApproved(uint256 tokenId, bool approved) external onlyOwner {
        Template storage t = _templates[tokenId];
        if (t.creator == address(0)) revert TemplateNotFound(tokenId);
        t.approved = approved;
        emit TemplateApprovalUpdated(tokenId, approved);
    }

    // ---------------------------------------------------------------------
    // Creation
    // ---------------------------------------------------------------------

    /// @notice Mint a community template (owned by its creator). Starts unapproved.
    function createTemplate(
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint256 royaltyPerUse
    ) external nonReentrant returns (uint256 tokenId) {
        _validate(width, height, data, royaltyPerUse);
        tokenId = nextTemplateId++;
        _templates[tokenId] = Template({
            creator: msg.sender,
            width: width,
            height: height,
            data: data,
            royaltyPerUse: royaltyPerUse,
            approved: false,
            builtin: false,
            uses: 0
        });
        _safeMint(msg.sender, tokenId);
        emit TemplateCreated(tokenId, msg.sender, width, height, royaltyPerUse, false);
    }

    /// @notice Mint an official / curated template. `creator` receives the royalties.
    function mintBuiltin(
        address creator,
        uint32 width,
        uint32 height,
        bytes calldata data,
        uint256 royaltyPerUse
    ) external onlyOwner nonReentrant returns (uint256 tokenId) {
        if (creator == address(0)) revert ZeroAddress();
        _validate(width, height, data, royaltyPerUse);
        tokenId = nextTemplateId++;
        _templates[tokenId] = Template({
            creator: creator,
            width: width,
            height: height,
            data: data,
            royaltyPerUse: royaltyPerUse,
            approved: true,
            builtin: true,
            uses: 0
        });
        _safeMint(creator, tokenId);
        emit TemplateCreated(tokenId, creator, width, height, royaltyPerUse, true);
    }

    /// @notice Creator adjusts the per-use royalty (capped at MAX_ROYALTY).
    function setRoyalty(uint256 tokenId, uint256 newRoyalty) external {
        Template storage t = _templates[tokenId];
        if (t.creator == address(0)) revert TemplateNotFound(tokenId);
        if (msg.sender != t.creator) revert NotCreator(msg.sender, t.creator);
        if (newRoyalty > MAX_ROYALTY) revert RoyaltyTooHigh(newRoyalty, MAX_ROYALTY);
        t.royaltyPerUse = newRoyalty;
        emit TemplateRoyaltyUpdated(tokenId, newRoyalty);
    }

    // ---------------------------------------------------------------------
    // Gameplay / royalties
    // ---------------------------------------------------------------------

    /// @notice Consume a template for `payer`: collects USDG royalty (if any) and counts the use.
    /// @dev Called by PixoGame. `payer` must have approved this contract for the royalty amount.
    function useTemplate(address payer, uint256 tokenId)
        external
        onlyGame
        nonReentrant
        returns (uint256 royaltyPaid)
    {
        Template storage t = _templates[tokenId];
        if (t.creator == address(0)) revert TemplateNotFound(tokenId);
        if (!t.approved) revert TemplateNotApproved(tokenId);

        royaltyPaid = t.royaltyPerUse;
        t.uses += 1;

        if (royaltyPaid > 0) {
            usdg.safeTransferFrom(payer, address(this), royaltyPaid);
            claimableRoyalties[t.creator] += royaltyPaid;
            totalClaimable += royaltyPaid;
        }

        emit TemplateUsed(tokenId, payer, royaltyPaid, t.uses);
    }

    /// @notice Creators withdraw accrued USDG royalties.
    function claimRoyalty() external nonReentrant returns (uint256 amount) {
        amount = claimableRoyalties[msg.sender];
        if (amount == 0) revert NothingToClaim();
        claimableRoyalties[msg.sender] = 0;
        totalClaimable -= amount;
        usdg.safeTransfer(msg.sender, amount);
        emit RoyaltyClaimed(msg.sender, amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function getTemplate(uint256 tokenId) external view returns (Template memory) {
        Template memory t = _templates[tokenId];
        if (t.creator == address(0)) revert TemplateNotFound(tokenId);
        return t;
    }

    function templateCount() external view returns (uint256) {
        return nextTemplateId - 1;
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _validate(uint32 width, uint32 height, bytes calldata data, uint256 royaltyPerUse) private pure {
        if (width == 0 || height == 0 || width > MAX_DIM || height > MAX_DIM) {
            revert InvalidDimensions(width, height);
        }
        uint32 expected = width * height;
        if (data.length != expected) revert DataLengthMismatch(expected, data.length);
        if (royaltyPerUse > MAX_ROYALTY) revert RoyaltyTooHigh(royaltyPerUse, MAX_ROYALTY);

        bool hasPixel = false;
        for (uint256 i = 0; i < data.length; ++i) {
            uint8 value = uint8(data[i]);
            if (value > 16) revert InvalidColor(value);
            if (value != 0) hasPixel = true;
        }
        if (!hasPixel) revert EmptyTemplate();
    }
}
