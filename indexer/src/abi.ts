import { parseAbi } from "viem";

export const pixoGameAbi = parseAbi([
  "event StrokePainted(address indexed painter, uint32 indexed crewId, uint8 indexed wallId, uint256 templateId, uint32 x, uint32 y, uint32 width, uint32 height, uint64 cost, uint32 empty, uint32 own, uint32 enemy)",
]);

export const crewRegistryAbi = parseAbi([
  "event CrewCreated(uint32 indexed crewId, address indexed captain, string name)",
  "event CrewJoined(uint32 indexed crewId, address indexed member)",
  "event CrewLeft(uint32 indexed crewId, address indexed member)",
  "event CrewActiveUpdated(uint32 indexed crewId, bool active)",
]);

export const templateRegistryAbi = parseAbi([
  "event TemplateCreated(uint256 indexed tokenId, address indexed creator, uint32 width, uint32 height, uint256 royaltyPerUse, bool builtin)",
  "event TemplateApprovalUpdated(uint256 indexed tokenId, bool approved)",
  "event TemplateUsed(uint256 indexed tokenId, address indexed user, uint256 royaltyPaid, uint64 uses)",
  "event RoyaltyClaimed(address indexed creator, uint256 amount)",
]);

export const seasonManagerAbi = parseAbi([
  "event SeasonStarted(uint256 indexed seasonId, uint64 startAt, uint64 endAt)",
  "event PoolSponsored(uint256 indexed seasonId, uint256 indexed wallId, address indexed sponsor, uint256 amount)",
  "event ContributionRecorded(uint256 indexed seasonId, uint32 indexed crewId, address indexed member, uint32 cells)",
  "event WallSettled(uint256 indexed seasonId, uint256 indexed wallId, uint32 championCrew, uint256 reservedPool)",
  "event SeasonSettled(uint256 indexed seasonId)",
  "event PrizeClaimed(uint256 indexed seasonId, uint256 indexed wallId, address indexed member, uint32 crewId, uint256 amount)",
  "function currentSeasonId() view returns (uint256)",
  "function seasons(uint256) view returns (uint64 startAt, uint64 endAt, bool settled)",
  "function pools(uint256 seasonId, uint256 wallId) view returns (uint256)",
  "function championCrew(uint256 seasonId, uint256 wallId) view returns (uint32)",
]);

export const wallEngineAbi = parseAbi([
  "function wallWords(uint256 wallId) view returns (uint256[])",
  "function topCrew(uint256 wallId) view returns (uint32)",
  "function controlShare(uint256 wallId, uint32 crewId) view returns (uint32)",
]);

export const WALL_COUNT = 8;
export const WALL_CELLS = 1024;
