// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";

import {MockUSDG} from "../src/mocks/MockUSDG.sol";
import {WallEngineSolidity} from "../src/WallEngineSolidity.sol";
import {PaintShop} from "../src/PaintShop.sol";
import {CrewRegistry} from "../src/CrewRegistry.sol";
import {TemplateRegistry} from "../src/TemplateRegistry.sol";
import {SeasonManager} from "../src/SeasonManager.sol";
import {PixoGame} from "../src/PixoGame.sol";
import {IWallEngineAdmin} from "../src/interfaces/IWallEngineAdmin.sol";

/// @title Deploy
/// @notice Deploys the full PIXO Solidity stack, wires it to the wall engine and seeds ten official
///         templates. Optionally starts the first season.
///
/// Required env:
///   PRIVATE_KEY               deployer private key (owner of the deployment)
/// Optional env:
///   WALL_ENGINE_ADDRESS       address of a deployed Stylus WallEngine (or another IWallEngine).
///                             If empty, deploys the 1:1 Solidity `WallEngineSolidity` fallback.
///                             (Stylus activations have been paused on Arbitrum chains since
///                             2026-10-02, so the fallback lets the game go live today.)
///   USDG_ADDRESS              default: real Paxos USDG on chain 42161, MockUSDG elsewhere
///   TREASURY                  paint-pack revenue receiver (default: deployer)
///   ADMIN                     receives ownership at the end (default: deployer, e.g. a Safe)
///   ARTIST_ADDRESS            built-in template royalty receiver (default: deployer)
///   SEASON_DURATION           first season length in seconds (default: 7 days)
///   START_SEASON              "true"/"false" (default: true)
contract Deploy is Script {
    address internal constant USDG_ARBITRUM_ONE = 0x004B506865409877C9fA29bfb1ebA929984B9bbC;
    uint64 internal constant DEFAULT_SEASON_DURATION = 7 days;

    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        address wallEngine = vm.envOr("WALL_ENGINE_ADDRESS", address(0));
        address usdgEnv = vm.envOr("USDG_ADDRESS", address(0));
        address treasury = vm.envOr("TREASURY", deployer);
        address admin = vm.envOr("ADMIN", deployer);
        address artist = vm.envOr("ARTIST_ADDRESS", deployer);
        uint64 seasonDuration = uint64(vm.envOr("SEASON_DURATION", uint256(DEFAULT_SEASON_DURATION)));
        bool startSeason = vm.envOr("START_SEASON", true);

        vm.startBroadcast(pk);

        bool fallbackEngine;
        if (wallEngine == address(0)) {
            // Stylus activations are paused on Arbitrum One / Nova and Sepolia, so use the 1:1
            // Solidity implementation of the same IWallEngine (same packing, pricing, ABI).
            wallEngine = address(new WallEngineSolidity(deployer));
            fallbackEngine = true;
        }

        address usdg = usdgEnv;
        if (usdg == address(0)) {
            if (block.chainid == 42161) {
                usdg = USDG_ARBITRUM_ONE;
            } else {
                usdg = address(new MockUSDG());
            }
        }

        PaintShop shop = new PaintShop(usdg, treasury);
        CrewRegistry crews = new CrewRegistry();
        TemplateRegistry templates = new TemplateRegistry(usdg);
        SeasonManager seasons = new SeasonManager(wallEngine, address(crews), usdg);
        PixoGame game = new PixoGame(
            wallEngine, address(shop), address(crews), address(templates), address(seasons)
        );

        // Wire the game into every module; bind the wall engine (one-time on the real Stylus engine).
        shop.setSpender(address(game), true);
        templates.setGame(address(game));
        seasons.setGame(address(game));
        IWallEngineAdmin(wallEngine).setGame(address(game));

        // Seed official templates (see comments; sizes and bytes are validated by TemplateRegistry).
        _seedTemplates(templates, artist);

        uint256 seasonId = 0;
        if (startSeason) {
            seasonId = game.startSeason(seasonDuration);
        }

        if (admin != deployer) {
            shop.transferOwnership(admin);
            crews.transferOwnership(admin);
            templates.transferOwnership(admin);
            seasons.transferOwnership(admin);
            game.transferOwnership(admin);
        }

        vm.stopBroadcast();

        console2.log("PIXO deployed");
        console2.log("  chainId       ", block.chainid);
        console2.log("  wallEngine    ", wallEngine);
        console2.log("  engineType    ", fallbackEngine ? "solidity-fallback" : "external/stylus");
        console2.log("  usdg          ", usdg);
        console2.log("  paintShop     ", address(shop));
        console2.log("  crewRegistry  ", address(crews));
        console2.log("  templateReg   ", address(templates));
        console2.log("  seasonManager ", address(seasons));
        console2.log("  pixoGame      ", address(game));
        console2.log("  templates     ", templates.templateCount());
        console2.log("  seasonId      ", seasonId);

        string memory obj = "deployment";
        vm.serializeUint(obj, "chainId", block.chainid);
        vm.serializeString(obj, "project", "PIXO");
        vm.serializeString(obj, "network", _networkName(block.chainid));
        vm.serializeAddress(obj, "wallEngine", wallEngine);
        vm.serializeAddress(obj, "usdg", usdg);
        vm.serializeAddress(obj, "treasury", treasury);
        vm.serializeAddress(obj, "admin", admin);
        vm.serializeAddress(obj, "artist", artist);
        vm.serializeAddress(obj, "paintShop", address(shop));
        vm.serializeAddress(obj, "crewRegistry", address(crews));
        vm.serializeAddress(obj, "templateRegistry", address(templates));
        vm.serializeAddress(obj, "seasonManager", address(seasons));
        vm.serializeAddress(obj, "pixoGame", address(game));
        vm.serializeUint(obj, "templateCount", templates.templateCount());
        vm.serializeUint(obj, "seasonId", seasonId);
        vm.serializeUint(obj, "seasonDuration", seasonDuration);
        vm.serializeBool(obj, "fallbackEngine", fallbackEngine);
        string memory json = vm.serializeString(
            obj, "engineType", fallbackEngine ? "solidity-fallback" : "external/stylus"
        );
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
        console2.log("Deployment written to", path);
    }

    function _networkName(uint256 chainId) internal pure returns (string memory) {
        if (chainId == 42161) return "arbitrum-one";
        if (chainId == 421614) return "arbitrum-sepolia";
        if (chainId == 4663) return "robinhood-chain";
        if (chainId == 31337) return "local-anvil";
        return "unknown";
    }

    /// @dev Ten official templates. Colours: 1 black, 2 off-white, 3 red, 4 yellow, 5 orange,
    ///      6 green, 7 teal, 8 sky, 9 blue, 14 gray. 0 = empty cell.
    function _seedTemplates(TemplateRegistry templates, address artist) internal {
        // Moldura (4x4 frame, free)
        templates.mintBuiltin(artist, 4, 4, hex"03030303030202030302020303030303", 0);
        // Estrela (3x3 yellow star, free)
        templates.mintBuiltin(artist, 3, 3, hex"000400040404000400", 0);
        // Coração (5x4 heart, free)
        templates.mintBuiltin(artist, 5, 4, hex"0003000300030303030300030303000000030000", 0);
        // Raio (3x5 lightning, free)
        templates.mintBuiltin(artist, 3, 5, hex"000404040400000400000404040400", 0);
        // Xadrez (4x2 checker, free)
        templates.mintBuiltin(artist, 4, 2, hex"0102010202010201", 0);
        // Cruz (5x5 green cross, 0.25 USDG royalty)
        templates.mintBuiltin(
            artist, 5, 5, hex"00000600000000060000060606060600000600000000060000", 250_000
        );
        // Onda (6x3 wave, 0.25 USDG royalty)
        templates.mintBuiltin(artist, 6, 3, hex"090900000808000909080800000007070000", 250_000);
        // Pixo Tag (6x3 diagonal tag, 0.25 USDG royalty)
        templates.mintBuiltin(artist, 6, 3, hex"010001000100000100010001010001000100", 250_000);
        // Sol (5x5 sun, 0.25 USDG royalty)
        templates.mintBuiltin(artist, 5, 5, hex"00000400000400050004000504050004000500040000040000", 250_000);
        // Olho (5x3 eye, 0.25 USDG royalty)
        templates.mintBuiltin(artist, 5, 3, hex"000e000e000e0209020e000e000e00", 250_000);
    }
}
