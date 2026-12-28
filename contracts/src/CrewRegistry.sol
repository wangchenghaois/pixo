// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title CrewRegistry
/// @notice On-chain graffiti crews. Crew ids start at 1 and must fit in 12 bits (max 4095)
///         because the Stylus WallEngine packs `crewId` into each wall cell.
contract CrewRegistry is Ownable {
    uint32 public constant MAX_CREW_ID = 4095;
    uint256 public constant MIN_NAME_LENGTH = 2;
    uint256 public constant MAX_NAME_LENGTH = 32;

    struct Crew {
        address captain;
        string name;
        uint64 createdAt;
        bool active;
    }

    /// @notice Next crew id to hand out (starts at 1; 0 means "no crew").
    uint32 public nextCrewId = 1;

    mapping(uint32 => Crew) private _crews;
    mapping(address => uint32) public crewOf;
    mapping(uint32 => address[]) private _members;
    mapping(uint32 => mapping(address => bool)) public isMember;

    event CrewCreated(uint32 indexed crewId, address indexed captain, string name);
    event CrewJoined(uint32 indexed crewId, address indexed member);
    event CrewLeft(uint32 indexed crewId, address indexed member);
    event CrewActiveUpdated(uint32 indexed crewId, bool active);

    error AlreadyInCrew(address account, uint32 crewId);
    error NotInCrew(address account);
    error CrewNotFound(uint32 crewId);
    error CrewInactive(uint32 crewId);
    error InvalidNameLength(uint256 length);
    error CrewLimitReached();
    error CaptainCannotLeave(uint32 crewId);

    constructor() Ownable(msg.sender) {}

    /// @notice Create a crew and become its captain.
    function createCrew(string calldata name) external returns (uint32 crewId) {
        uint32 existing = crewOf[msg.sender];
        if (existing != 0) revert AlreadyInCrew(msg.sender, existing);

        uint256 len = bytes(name).length;
        if (len < MIN_NAME_LENGTH || len > MAX_NAME_LENGTH) revert InvalidNameLength(len);

        crewId = nextCrewId;
        if (crewId > MAX_CREW_ID) revert CrewLimitReached();
        nextCrewId = crewId + 1;

        _crews[crewId] = Crew({
            captain: msg.sender,
            name: name,
            createdAt: uint64(block.timestamp),
            active: true
        });
        crewOf[msg.sender] = crewId;
        _members[crewId].push(msg.sender);
        isMember[crewId][msg.sender] = true;

        emit CrewCreated(crewId, msg.sender, name);
        emit CrewJoined(crewId, msg.sender);
    }

    /// @notice Join an active crew. A wallet can belong to at most one crew.
    function joinCrew(uint32 crewId) external {
        uint32 existing = crewOf[msg.sender];
        if (existing != 0) revert AlreadyInCrew(msg.sender, existing);
        Crew storage crew = _crews[crewId];
        if (crew.captain == address(0)) revert CrewNotFound(crewId);
        if (!crew.active) revert CrewInactive(crewId);

        crewOf[msg.sender] = crewId;
        _members[crewId].push(msg.sender);
        isMember[crewId][msg.sender] = true;
        emit CrewJoined(crewId, msg.sender);
    }

    /// @notice Leave your crew (captains cannot leave; members can).
    function leaveCrew() external {
        uint32 crewId = crewOf[msg.sender];
        if (crewId == 0) revert NotInCrew(msg.sender);
        if (_crews[crewId].captain == msg.sender) revert CaptainCannotLeave(crewId);

        delete crewOf[msg.sender];
        isMember[crewId][msg.sender] = false;

        address[] storage members_ = _members[crewId];
        uint256 length = members_.length;
        for (uint256 i = 0; i < length; ++i) {
            if (members_[i] == msg.sender) {
                members_[i] = members_[length - 1];
                members_.pop();
                break;
            }
        }
        emit CrewLeft(crewId, msg.sender);
    }

    /// @notice Moderation switch. Owner (multisig/Safe in production) can deactivate a crew.
    function setCrewActive(uint32 crewId, bool active) external onlyOwner {
        Crew storage crew = _crews[crewId];
        if (crew.captain == address(0)) revert CrewNotFound(crewId);
        crew.active = active;
        emit CrewActiveUpdated(crewId, active);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function getCrew(uint32 crewId) external view returns (Crew memory) {
        if (_crews[crewId].captain == address(0)) revert CrewNotFound(crewId);
        return _crews[crewId];
    }

    function crewExists(uint32 crewId) external view returns (bool) {
        return _crews[crewId].captain != address(0);
    }

    function membersOf(uint32 crewId) external view returns (address[] memory) {
        if (_crews[crewId].captain == address(0)) revert CrewNotFound(crewId);
        return _members[crewId];
    }

    function memberCount(uint32 crewId) external view returns (uint256) {
        if (_crews[crewId].captain == address(0)) revert CrewNotFound(crewId);
        return _members[crewId].length;
    }
}
