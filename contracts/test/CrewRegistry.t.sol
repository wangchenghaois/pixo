// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {CrewRegistry} from "../src/CrewRegistry.sol";

contract CrewRegistryTest is Test {
    CrewRegistry internal registry;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    function setUp() public {
        registry = new CrewRegistry();
    }

    function test_CreateCrew() public {
        vm.prank(alice);
        uint32 crewId = registry.createCrew("Os Reis");

        assertEq(crewId, 1);
        assertEq(registry.nextCrewId(), 2);
        assertEq(registry.crewOf(alice), 1);
        assertTrue(registry.isMember(1, alice));
        assertTrue(registry.crewExists(1));
        assertEq(registry.memberCount(1), 1);

        CrewRegistry.Crew memory crew = registry.getCrew(1);
        assertEq(crew.captain, alice);
        assertEq(crew.name, "Os Reis");
        assertEq(crew.createdAt, uint64(block.timestamp));
        assertTrue(crew.active);

        address[] memory members = registry.membersOf(1);
        assertEq(members.length, 1);
        assertEq(members[0], alice);
    }

    function test_RevertWhen_AlreadyInCrew() public {
        vm.prank(alice);
        registry.createCrew("Os Reis");

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.AlreadyInCrew.selector, alice, 1));
        registry.createCrew("Outra");
    }

    function test_RevertWhen_InvalidNameLength() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.InvalidNameLength.selector, 1));
        registry.createCrew("A");

        string memory tooLong = "123456789012345678901234567890123";
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.InvalidNameLength.selector, 33));
        registry.createCrew(tooLong);
        vm.stopPrank();
    }

    function test_JoinCrew() public {
        vm.prank(alice);
        registry.createCrew("Os Reis");

        vm.prank(bob);
        registry.joinCrew(1);

        assertEq(registry.crewOf(bob), 1);
        assertTrue(registry.isMember(1, bob));
        assertEq(registry.memberCount(1), 2);

        address[] memory members = registry.membersOf(1);
        assertEq(members.length, 2);
        assertEq(members[0], alice);
        assertEq(members[1], bob);
    }

    function test_RevertWhen_JoinMissingCrew() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.CrewNotFound.selector, 99));
        registry.joinCrew(99);
    }

    function test_RevertWhen_JoinInactiveCrew() public {
        vm.prank(alice);
        registry.createCrew("Os Reis");
        registry.setCrewActive(1, false);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.CrewInactive.selector, 1));
        registry.joinCrew(1);
    }

    function test_LeaveCrew() public {
        vm.prank(alice);
        registry.createCrew("Os Reis");
        vm.prank(bob);
        registry.joinCrew(1);
        vm.prank(carol);
        registry.joinCrew(1);
        assertEq(registry.memberCount(1), 3);

        vm.prank(bob);
        registry.leaveCrew();

        assertEq(registry.crewOf(bob), 0);
        assertFalse(registry.isMember(1, bob));
        assertEq(registry.memberCount(1), 2);
        address[] memory members = registry.membersOf(1);
        assertEq(members.length, 2);
        assertEq(members[0], alice);
        assertEq(members[1], carol); // swap-and-pop keeps the last member in place
    }

    function test_RevertWhen_CaptainLeaves() public {
        vm.prank(alice);
        registry.createCrew("Os Reis");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.CaptainCannotLeave.selector, 1));
        registry.leaveCrew();
    }

    function test_RevertWhen_LeaveWithoutCrew() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.NotInCrew.selector, bob));
        registry.leaveCrew();
    }

    function test_SetCrewActive_OnlyOwner() public {
        vm.prank(alice);
        registry.createCrew("Os Reis");

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, bob));
        registry.setCrewActive(1, false);

        registry.setCrewActive(1, false);
        assertFalse(registry.getCrew(1).active);

        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.CrewNotFound.selector, 42));
        registry.setCrewActive(42, false);
    }

    function test_SecondCrewGetsNextId() public {
        vm.prank(alice);
        uint32 first = registry.createCrew("Os Reis");
        vm.prank(carol);
        uint32 second = registry.createCrew("As Rainhas");

        assertEq(first, 1);
        assertEq(second, 2);
        assertEq(registry.crewOf(carol), 2);
    }

    function test_GetMissingCrewReverts() public {
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.CrewNotFound.selector, 7));
        registry.getCrew(7);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.CrewNotFound.selector, 7));
        registry.membersOf(7);
        vm.expectRevert(abi.encodeWithSelector(CrewRegistry.CrewNotFound.selector, 7));
        registry.memberCount(7);
    }
}
