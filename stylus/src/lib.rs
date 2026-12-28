//! PIXO Wall Engine — Arbitrum Stylus (Rust)
//!
//! Holds the authoritative state of every district wall as packed 16-bit cells:
//!   cell = ownerCrewId (12 bits) << 4 | colorIndex (4 bits)
//! 16 cells are packed into one `uint256` (16 bits each).
//! Each wall is 32x32 cells = 64 words. There are 8 walls in Genesis.
//!
//! Only the `PixoGame` contract (configured in the constructor) may call `paint`.
//! Everyone can read quotes, control shares, rankings and the on-chain SVG.

#![cfg_attr(not(any(test, feature = "export-abi")), no_main)]
#![cfg_attr(not(any(test, feature = "export-abi")), no_std)]

#[macro_use]
extern crate alloc;

use alloc::string::String;
use alloc::vec::Vec;
use core::fmt::Write as _;

use stylus_sdk::{
    alloy_primitives::{Address, Bytes, U256},
    alloy_sol_types::sol,
    prelude::*,
    storage::{StorageAddress, StorageMap, StorageU256},
};

/// Number of district walls in the Genesis season.
pub const WALL_COUNT: u64 = 8;
/// Cells per wall row / column.
pub const WALL_SIZE: u32 = 32;
/// Largest template side length (cells).
pub const MAX_TEMPLATE_DIM: u32 = 8;
/// Largest crew id that fits in 12 bits. Crew ids are 1..=4095; 0 means unclaimed.
pub const MAX_CREW_ID: u32 = 0x0FFF;
/// 32 rows * 2 words per row.
pub const WORDS_PER_WALL: usize = 64;

/// Paint credit cost per empty cell.
pub const COST_EMPTY: u64 = 1;
/// Paint credit cost per cell owned by the painting crew.
pub const COST_OWN: u64 = 1;
/// Paint credit cost per cell owned by a rival crew.
pub const COST_ENEMY: u64 = 2;

/// 16-colour São Paulo inspired palette (index 0..15).
pub const PALETTE: [&str; 16] = [
    "#111111", "#f5f0e6", "#ff3b30", "#ffcc00", "#ff8a00", "#34c759", "#00c7be", "#30b0c7",
    "#007aff", "#5856d6", "#af52de", "#ff2d55", "#a2845e", "#8e8e93", "#d4d4d4", "#1f3a93",
];

sol! {
    /// Emitted for every successful spray.
    event Painted(
        uint256 indexed wallId,
        uint32 indexed crewId,
        uint32 x,
        uint32 y,
        uint32 width,
        uint32 height,
        uint64 cost,
        uint32 empty,
        uint32 own,
        uint32 enemy
    );

    /// Emitted when the game clears a wall for a fresh season.
    event WallReset(uint256 indexed wallId);

    /// Emitted when the owner binds the PixoGame contract.
    event GameUpdated(address indexed game);

    error NotOwner(address caller);
    error GameAlreadySet();
    error ZeroAddress();
    error NotGame(address caller);
    error InvalidWall(uint256 id);
    error InvalidCrew(uint32 id);
    error InvalidTemplate(uint32 width, uint32 height, uint32 expected, uint32 actual);
    error OutOfBounds(uint32 x, uint32 y, uint32 width, uint32 height);
    error InvalidColor(uint8 value);
}

/// Every way the engine can revert.
#[derive(SolidityError)]
pub enum WallError {
    NotOwner(NotOwner),
    GameAlreadySet(GameAlreadySet),
    ZeroAddress(ZeroAddress),
    NotGame(NotGame),
    InvalidWall(InvalidWall),
    InvalidCrew(InvalidCrew),
    InvalidTemplate(InvalidTemplate),
    OutOfBounds(OutOfBounds),
    InvalidColor(InvalidColor),
}

impl core::fmt::Debug for WallError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            WallError::NotOwner(_) => f.write_str("NotOwner"),
            WallError::GameAlreadySet(_) => f.write_str("GameAlreadySet"),
            WallError::ZeroAddress(_) => f.write_str("ZeroAddress"),
            WallError::NotGame(_) => f.write_str("NotGame"),
            WallError::InvalidWall(_) => f.write_str("InvalidWall"),
            WallError::InvalidCrew(_) => f.write_str("InvalidCrew"),
            WallError::InvalidTemplate(_) => f.write_str("InvalidTemplate"),
            WallError::OutOfBounds(_) => f.write_str("OutOfBounds"),
            WallError::InvalidColor(_) => f.write_str("InvalidColor"),
        }
    }
}

/// Authoritative, packed wall state.
#[storage]
#[entrypoint]
pub struct WallEngine {
    /// One-time deployer/admin; may call `set_game` exactly once.
    owner: StorageAddress,
    /// The only address allowed to mutate walls (`PixoGame`). Zero until `set_game`.
    game: StorageAddress,
    /// word key = (wall_id << 6) | (row * 2 + half)
    walls: StorageMap<U256, StorageU256>,
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested on native targets)
// ---------------------------------------------------------------------------

#[inline]
fn word_key(wall_id: U256, word_index: usize) -> U256 {
    (wall_id << 6) | U256::from(word_index as u64)
}

#[inline]
fn extract_cell(word: U256, shift: usize) -> u16 {
    ((word >> shift) & U256::from(0xFFFFu64)).to::<u16>()
}

#[inline]
fn cell_at(w0: U256, w1: U256, col: usize) -> u16 {
    if col < 16 {
        extract_cell(w0, col * 16)
    } else {
        extract_cell(w1, (col - 16) * 16)
    }
}

#[inline]
fn owner_of(cell: u16) -> u32 {
    (cell >> 4) as u32
}

#[inline]
fn color_of(cell: u16) -> u8 {
    (cell & 0x0F) as u8
}

/// 0 = empty, 1 = own, 2 = rival.
#[inline]
fn classify(cell: u16, crew_id: u32) -> u8 {
    if cell == 0 {
        0
    } else if owner_of(cell) == crew_id {
        1
    } else {
        2
    }
}

#[inline]
fn make_cell(crew_id: u32, template_byte: u8) -> u16 {
    // template_byte is 1..=16, so color index is 0..=15.
    ((crew_id as u16) << 4) | ((template_byte - 1) as u16)
}

fn validate_wall(wall_id: U256) -> Result<(), WallError> {
    if wall_id >= U256::from(WALL_COUNT) {
        return Err(WallError::InvalidWall(InvalidWall { id: wall_id }));
    }
    Ok(())
}

fn validate_crew(crew_id: u32) -> Result<(), WallError> {
    if crew_id == 0 || crew_id > MAX_CREW_ID {
        return Err(WallError::InvalidCrew(InvalidCrew { id: crew_id }));
    }
    Ok(())
}

fn validate_geometry(
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<(), WallError> {
    if width == 0 || height == 0 || width > MAX_TEMPLATE_DIM || height > MAX_TEMPLATE_DIM {
        return Err(WallError::InvalidTemplate(InvalidTemplate {
            width,
            height,
            expected: 1,
            actual: 0,
        }));
    }
    if x + width > WALL_SIZE || y + height > WALL_SIZE {
        return Err(WallError::OutOfBounds(OutOfBounds {
            x,
            y,
            width,
            height,
        }));
    }
    Ok(())
}

fn validate_template(
    data: &[u8],
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<(), WallError> {
    validate_geometry(x, y, width, height)?;
    let expected = width * height;
    if data.len() as u32 != expected {
        return Err(WallError::InvalidTemplate(InvalidTemplate {
            width,
            height,
            expected,
            actual: data.len() as u32,
        }));
    }
    for &b in data {
        if b > 16 {
            return Err(WallError::InvalidColor(InvalidColor { value: b }));
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[public]
impl WallEngine {
    /// Atomic deployment initialiser: records the one-time admin (usually the deployer).
    /// The admin must then call `set_game` with the deployed PixoGame address.
    #[constructor]
    pub fn constructor(&mut self, owner: Address) -> Result<(), Vec<u8>> {
        if owner == Address::ZERO {
            return Err(b"invalid owner address".to_vec());
        }
        self.owner.set(owner);
        Ok(())
    }

    /// One-time admin (can bind the game contract once).
    pub fn owner(&self) -> Address {
        self.owner.get()
    }

    /// The game contract allowed to write to walls.
    pub fn game(&self) -> Address {
        self.game.get()
    }

    /// Bind the PixoGame contract exactly once. Callable only by `owner`.
    pub fn set_game(&mut self, game: Address) -> Result<(), WallError> {
        let caller = self.vm().msg_sender();
        if caller != self.owner.get() {
            return Err(WallError::NotOwner(NotOwner { caller }));
        }
        if game == Address::ZERO {
            return Err(WallError::ZeroAddress(ZeroAddress {}));
        }
        if self.game.get() != Address::ZERO {
            return Err(WallError::GameAlreadySet(GameAlreadySet {}));
        }
        self.game.set(game);
        self.vm().log(GameUpdated { game });
        Ok(())
    }

    /// Price a spray before sending it. Read-only.
    ///
    /// Returns `(cost, empty, own, enemy)` where counts are the numbers of
    /// non-empty template cells hitting each kind of target cell.
    pub fn quote(
        &self,
        wall_id: U256,
        x: u32,
        y: u32,
        width: u32,
        height: u32,
        data: Bytes,
        crew_id: u32,
    ) -> Result<(u64, u32, u32, u32), WallError> {
        validate_wall(wall_id)?;
        validate_crew(crew_id)?;
        validate_template(data.as_ref(), x, y, width, height)?;

        let mut cost = 0u64;
        let mut empty = 0u32;
        let mut own = 0u32;
        let mut enemy = 0u32;

        let mut ty = 0u32;
        while ty < height {
            let row = (y + ty) as usize;
            let w0 = self.walls.get(word_key(wall_id, row * 2));
            let w1 = self.walls.get(word_key(wall_id, row * 2 + 1));
            let mut tx = 0u32;
            while tx < width {
                let byte = data[(ty * width + tx) as usize];
                if byte != 0 {
                    let cell = cell_at(w0, w1, (x + tx) as usize);
                    match classify(cell, crew_id) {
                        0 => {
                            empty += 1;
                            cost += COST_EMPTY;
                        }
                        1 => {
                            own += 1;
                            cost += COST_OWN;
                        }
                        _ => {
                            enemy += 1;
                            cost += COST_ENEMY;
                        }
                    }
                }
                tx += 1;
            }
            ty += 1;
        }
        Ok((cost, empty, own, enemy))
    }

    /// Apply a spray. Only callable by the configured `PixoGame` contract.
    ///
    /// Empty bytes in `data` leave the cell untouched. Bytes 1..=16 select the
    /// colour index (byte - 1). Ownership is transferred to `crew_id`.
    pub fn paint(
        &mut self,
        wall_id: U256,
        x: u32,
        y: u32,
        width: u32,
        height: u32,
        data: Bytes,
        crew_id: u32,
    ) -> Result<(u64, u32, u32, u32), WallError> {
        let caller = self.vm().msg_sender();
        if caller != self.game.get() {
            return Err(WallError::NotGame(NotGame { caller }));
        }
        validate_wall(wall_id)?;
        validate_crew(crew_id)?;
        validate_template(data.as_ref(), x, y, width, height)?;

        let mut cost = 0u64;
        let mut empty = 0u32;
        let mut own = 0u32;
        let mut enemy = 0u32;

        let mut ty = 0u32;
        while ty < height {
            let row = (y + ty) as usize;
            let gx_first = x as usize;
            let gx_last = (x + width - 1) as usize;
            let w_first = gx_first / 16;
            let w_last = gx_last / 16;
            let n_words = w_last - w_first + 1; // 1 or 2 (width <= 8)
            let mut words = [U256::ZERO; 2];
            let mut keys = [U256::ZERO; 2];
            let mut changed = [false; 2];

            let mut i = 0usize;
            while i < n_words {
                let key = word_key(wall_id, row * 2 + w_first + i);
                keys[i] = key;
                words[i] = self.walls.get(key);
                i += 1;
            }

            let mut tx = 0u32;
            while tx < width {
                let byte = data[(ty * width + tx) as usize];
                if byte != 0 {
                    let gx = (x + tx) as usize;
                    let wi = gx / 16 - w_first;
                    let shift = (gx % 16) * 16;
                    let old_cell = extract_cell(words[wi], shift);
                    match classify(old_cell, crew_id) {
                        0 => {
                            empty += 1;
                            cost += COST_EMPTY;
                        }
                        1 => {
                            own += 1;
                            cost += COST_OWN;
                        }
                        _ => {
                            enemy += 1;
                            cost += COST_ENEMY;
                        }
                    }
                    let new_cell = make_cell(crew_id, byte);
                    if new_cell != old_cell {
                        let mask = U256::from(0xFFFFu64) << shift;
                        words[wi] = (words[wi] & !mask) | (U256::from(new_cell) << shift);
                        changed[wi] = true;
                    }
                }
                tx += 1;
            }

            let mut j = 0usize;
            while j < n_words {
                if changed[j] {
                    self.walls.insert(keys[j], words[j]);
                }
                j += 1;
            }
            ty += 1;
        }

        self.vm().log(Painted {
            wallId: wall_id,
            crewId: crew_id,
            x,
            y,
            width,
            height,
            cost,
            empty,
            own,
            enemy,
        });

        Ok((cost, empty, own, enemy))
    }

    /// Clear a wall for a new season. Only callable by `PixoGame`.
    pub fn reset_wall(&mut self, wall_id: U256) -> Result<(), WallError> {
        let caller = self.vm().msg_sender();
        if caller != self.game.get() {
            return Err(WallError::NotGame(NotGame { caller }));
        }
        validate_wall(wall_id)?;
        let mut w = 0usize;
        while w < WORDS_PER_WALL {
            let key = word_key(wall_id, w);
            if self.walls.get(key) != U256::ZERO {
                self.walls.insert(key, U256::ZERO);
            }
            w += 1;
        }
        self.vm().log(WallReset { wallId: wall_id });
        Ok(())
    }

    /// Number of cells on a wall currently owned by `crew_id`.
    pub fn control_share(&self, wall_id: U256, crew_id: u32) -> Result<u32, WallError> {
        validate_wall(wall_id)?;
        validate_crew(crew_id)?;
        let mut count = 0u32;
        let mut w = 0usize;
        while w < WORDS_PER_WALL {
            let word = self.walls.get(word_key(wall_id, w));
            let mut i = 0usize;
            while i < 16 {
                let cell = extract_cell(word, i * 16);
                if cell != 0 && owner_of(cell) == crew_id {
                    count += 1;
                }
                i += 1;
            }
            w += 1;
        }
        Ok(count)
    }

    /// Crew with the most cells on the wall. Ties break to the smaller crew id.
    /// Returns 0 when the wall is completely blank.
    pub fn top_crew(&self, wall_id: U256) -> Result<u32, WallError> {
        validate_wall(wall_id)?;
        let mut counts: Vec<(u32, u32)> = Vec::new();
        let mut w = 0usize;
        while w < WORDS_PER_WALL {
            let word = self.walls.get(word_key(wall_id, w));
            let mut i = 0usize;
            while i < 16 {
                let cell = extract_cell(word, i * 16);
                let owner = owner_of(cell);
                if owner != 0 {
                    if let Some(entry) = counts.iter_mut().find(|(id, _)| *id == owner) {
                        entry.1 += 1;
                    } else {
                        counts.push((owner, 1));
                    }
                }
                i += 1;
            }
            w += 1;
        }
        let mut best_id = 0u32;
        let mut best_count = 0u32;
        for (id, count) in counts {
            if count > best_count || (count == best_count && (best_id == 0 || id < best_id)) {
                best_id = id;
                best_count = count;
            }
        }
        Ok(best_id)
    }

    /// All 64 packed words of a wall (row-major: row * 2 + half).
    pub fn wall_words(&self, wall_id: U256) -> Result<Vec<U256>, WallError> {
        validate_wall(wall_id)?;
        let mut out: Vec<U256> = Vec::with_capacity(WORDS_PER_WALL);
        let mut w = 0usize;
        while w < WORDS_PER_WALL {
            out.push(self.walls.get(word_key(wall_id, w)));
            w += 1;
        }
        Ok(out)
    }

    /// Render the wall as a compact, fully on-chain SVG (one rect per colour run).
    pub fn render_svg(&self, wall_id: U256) -> Result<String, WallError> {
        validate_wall(wall_id)?;
        let mut svg = String::new();
        let _ = write!(
            &mut svg,
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 32 32\" shape-rendering=\"crispEdges\"><rect width=\"32\" height=\"32\" fill=\"#0b0b0f\"/>"
        );
        let mut row = 0usize;
        while row < WALL_SIZE as usize {
            let w0 = self.walls.get(word_key(wall_id, row * 2));
            let w1 = self.walls.get(word_key(wall_id, row * 2 + 1));
            let mut col = 0usize;
            while col < WALL_SIZE as usize {
                let cell = cell_at(w0, w1, col);
                if cell == 0 {
                    col += 1;
                    continue;
                }
                let color = color_of(cell);
                let mut run = 1usize;
                while col + run < WALL_SIZE as usize {
                    let next = cell_at(w0, w1, col + run);
                    if next == 0 || color_of(next) != color {
                        break;
                    }
                    run += 1;
                }
                let _ = write!(
                    &mut svg,
                    "<rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"1\" fill=\"{}\"/>",
                    col, row, run, PALETTE[color as usize]
                );
                col += run;
            }
            row += 1;
        }
        svg.push_str("</svg>");
        Ok(svg)
    }
}

// ---------------------------------------------------------------------------
// Native tests (stylus-test TestVM, no chain required)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use stylus_sdk::alloy_primitives::address;
    use stylus_sdk::testing::*;

    const GAME: Address = address!("00000000000000000000000000000000000000aa");

    fn deploy() -> (TestVM, WallEngine) {
        let vm = TestVMBuilder::new().sender(GAME).build();
        let mut engine = WallEngine::from(&vm);
        engine.constructor(GAME).expect("constructor");
        engine.set_game(GAME).expect("set_game");
        (vm, engine)
    }

    fn wall(n: u64) -> U256 {
        U256::from(n)
    }

    #[test]
    fn constructor_and_set_game() {
        let vm = TestVMBuilder::new().sender(GAME).build();
        let mut engine = WallEngine::from(&vm);
        assert!(engine.constructor(Address::ZERO).is_err());
        engine.constructor(GAME).unwrap();
        assert_eq!(engine.owner(), GAME);
        assert_eq!(engine.game(), Address::ZERO);

        // set_game is one-time, non-zero, and owner-only.
        assert!(matches!(
            engine.set_game(Address::ZERO),
            Err(WallError::ZeroAddress(_))
        ));
        engine.set_game(GAME).unwrap();
        assert_eq!(engine.game(), GAME);
        assert!(matches!(
            engine.set_game(GAME),
            Err(WallError::GameAlreadySet(_))
        ));

        let other = address!("00000000000000000000000000000000000000bb");
        let vm2 = TestVMBuilder::new().sender(other).build();
        let mut engine2 = WallEngine::from(&vm2);
        engine2.constructor(GAME).unwrap();
        assert!(matches!(
            engine2.set_game(other),
            Err(WallError::NotOwner(_))
        ));
    }

    #[test]
    fn quote_blank_wall() {
        let (_vm, engine) = deploy();
        // 2x2 template, all four cells painted with colours 1..4
        let data = Bytes::from(vec![1u8, 2, 3, 4]);
        let (cost, empty, own, enemy) = engine.quote(wall(0), 0, 0, 2, 2, data, 1).unwrap();
        assert_eq!((cost, empty, own, enemy), (4, 4, 0, 0));
    }

    #[test]
    fn quote_empty_bytes_are_skipped() {
        let (_vm, engine) = deploy();
        let data = Bytes::from(vec![1u8, 0, 0, 4]);
        let (cost, empty, own, enemy) = engine.quote(wall(0), 0, 0, 2, 2, data, 1).unwrap();
        assert_eq!((cost, empty, own, enemy), (2, 2, 0, 0));
    }

    #[test]
    fn paint_then_overpaint_costs_and_ownership() {
        let (_vm, mut engine) = deploy();

        // Crew 1 paints a 2x2 block at (0,0)
        let (cost, empty, own, enemy) = engine
            .paint(wall(0), 0, 0, 2, 2, Bytes::from(vec![1u8, 2, 3, 4]), 1)
            .unwrap();
        assert_eq!((cost, empty, own, enemy), (4, 4, 0, 0));
        assert_eq!(engine.control_share(wall(0), 1).unwrap(), 4);
        assert_eq!(engine.top_crew(wall(0)).unwrap(), 1);

        // Same crew repaints: all own cells cost 1
        let (cost, empty, own, enemy) = engine
            .paint(wall(0), 0, 0, 2, 2, Bytes::from(vec![5u8, 6, 7, 8]), 1)
            .unwrap();
        assert_eq!((cost, empty, own, enemy), (4, 0, 4, 0));
        assert_eq!(engine.control_share(wall(0), 1).unwrap(), 4);

        // Crew 2 covers the same block: all cells are enemy cells, cost 2 each
        let (cost, empty, own, enemy) = engine
            .paint(wall(0), 0, 0, 2, 2, Bytes::from(vec![9u8, 9, 9, 9]), 2)
            .unwrap();
        assert_eq!((cost, empty, own, enemy), (8, 0, 0, 4));
        assert_eq!(engine.control_share(wall(0), 1).unwrap(), 0);
        assert_eq!(engine.control_share(wall(0), 2).unwrap(), 4);
        assert_eq!(engine.top_crew(wall(0)).unwrap(), 2);
    }

    #[test]
    fn paint_across_word_boundary() {
        let (_vm, mut engine) = deploy();
        // spans columns 14,15,16,17 on row 3 -> two packed words in that row
        let (cost, empty, own, enemy) = engine
            .paint(wall(2), 14, 3, 4, 1, Bytes::from(vec![1u8, 2, 3, 4]), 7)
            .unwrap();
        assert_eq!((cost, empty, own, enemy), (4, 4, 0, 0));
        assert_eq!(engine.control_share(wall(2), 7).unwrap(), 4);
        // only the expected words are non-zero: row 3, words 6 and 7
        let words = engine.wall_words(wall(2)).unwrap();
        for (i, w) in words.iter().enumerate() {
            if i == 6 || i == 7 {
                assert_ne!(*w, U256::ZERO, "word {i} should be populated");
            } else {
                assert_eq!(*w, U256::ZERO, "word {i} should be empty");
            }
        }
    }

    #[test]
    fn top_crew_tie_breaks_to_smaller_id() {
        let (_vm, mut engine) = deploy();
        // crew 9 paints 2 cells, crew 4 paints 2 cells elsewhere -> tie, crew 4 wins
        engine
            .paint(wall(1), 0, 0, 2, 1, Bytes::from(vec![1u8, 2]), 9)
            .unwrap();
        engine
            .paint(wall(1), 4, 4, 2, 1, Bytes::from(vec![3u8, 4]), 4)
            .unwrap();
        assert_eq!(engine.control_share(wall(1), 9).unwrap(), 2);
        assert_eq!(engine.control_share(wall(1), 4).unwrap(), 2);
        assert_eq!(engine.top_crew(wall(1)).unwrap(), 4);
    }

    #[test]
    fn top_crew_counts_only_current_owner() {
        let (_vm, mut engine) = deploy();
        engine
            .paint(wall(3), 0, 0, 3, 1, Bytes::from(vec![1u8, 2, 3]), 5)
            .unwrap();
        engine
            .paint(wall(3), 0, 0, 1, 1, Bytes::from(vec![8u8]), 6)
            .unwrap();
        assert_eq!(engine.control_share(wall(3), 5).unwrap(), 2);
        assert_eq!(engine.control_share(wall(3), 6).unwrap(), 1);
        assert_eq!(engine.top_crew(wall(3)).unwrap(), 5);
    }

    #[test]
    fn blank_wall_top_crew_is_zero() {
        let (_vm, engine) = deploy();
        assert_eq!(engine.top_crew(wall(0)).unwrap(), 0);
    }

    #[test]
    fn validation_errors() {
        let (_vm, mut engine) = deploy();

        assert!(matches!(
            engine.quote(wall(8), 0, 0, 1, 1, Bytes::from(vec![1u8]), 1),
            Err(WallError::InvalidWall(_))
        ));
        assert!(matches!(
            engine.quote(wall(0), 0, 0, 1, 1, Bytes::from(vec![1u8]), 0),
            Err(WallError::InvalidCrew(_))
        ));
        assert!(matches!(
            engine.quote(wall(0), 0, 0, 1, 1, Bytes::from(vec![1u8]), 4096),
            Err(WallError::InvalidCrew(_))
        ));
        // too wide
        assert!(matches!(
            engine.quote(wall(0), 0, 0, 9, 1, Bytes::from(vec![1u8; 9]), 1),
            Err(WallError::InvalidTemplate(_))
        ));
        // data length mismatch
        assert!(matches!(
            engine.quote(wall(0), 0, 0, 2, 2, Bytes::from(vec![1u8; 3]), 1),
            Err(WallError::InvalidTemplate(_))
        ));
        // out of bounds
        assert!(matches!(
            engine.quote(wall(0), 31, 0, 2, 1, Bytes::from(vec![1u8; 2]), 1),
            Err(WallError::OutOfBounds(_))
        ));
        // invalid colour byte (>16)
        assert!(matches!(
            engine.quote(wall(0), 0, 0, 1, 1, Bytes::from(vec![17u8]), 1),
            Err(WallError::InvalidColor(_))
        ));
        // paint path also rejects bad input
        assert!(matches!(
            engine.paint(wall(0), 0, 0, 2, 2, Bytes::from(vec![1u8; 3]), 1),
            Err(WallError::InvalidTemplate(_))
        ));
    }

    #[test]
    fn paint_rejects_non_game_caller() {
        // The attacker is the engine owner, so it may bind GAME, but it is not GAME itself.
        let attacker = address!("00000000000000000000000000000000000000bb");
        let vm = TestVMBuilder::new().sender(attacker).build();
        let mut engine = WallEngine::from(&vm);
        engine.constructor(attacker).unwrap();
        engine.set_game(GAME).unwrap();
        let res = engine.paint(wall(0), 0, 0, 1, 1, Bytes::from(vec![1u8]), 1);
        assert!(matches!(res, Err(WallError::NotGame(_))));
    }

    #[test]
    fn render_svg_contains_painted_colour() {
        let (_vm, mut engine) = deploy();
        engine
            .paint(wall(0), 0, 0, 2, 1, Bytes::from(vec![1u8, 1]), 3)
            .unwrap();
        let svg = engine.render_svg(wall(0)).unwrap();
        assert!(svg.starts_with("<svg "));
        assert!(svg.ends_with("</svg>"));
        // colour byte 1 -> colour index 0 -> palette #111111, one run of width 2
        assert!(svg.contains("fill=\"#111111\""));
        assert!(svg.contains("width=\"2\""));
    }

    #[test]
    fn reset_wall_clears_state() {
        let (_vm, mut engine) = deploy();
        engine
            .paint(wall(0), 0, 0, 2, 2, Bytes::from(vec![1u8, 2, 3, 4]), 1)
            .unwrap();
        assert_eq!(engine.control_share(wall(0), 1).unwrap(), 4);
        engine.reset_wall(wall(0)).unwrap();
        assert_eq!(engine.control_share(wall(0), 1).unwrap(), 0);
        assert_eq!(engine.top_crew(wall(0)).unwrap(), 0);
        let words = engine.wall_words(wall(0)).unwrap();
        assert!(words.iter().all(|w| *w == U256::ZERO));
    }

    #[test]
    fn reset_wall_rejects_non_game_caller() {
        let attacker = address!("00000000000000000000000000000000000000bb");
        let vm = TestVMBuilder::new().sender(attacker).build();
        let mut engine = WallEngine::from(&vm);
        engine.constructor(attacker).unwrap();
        engine.set_game(GAME).unwrap();
        assert!(matches!(engine.reset_wall(wall(0)), Err(WallError::NotGame(_))));
    }

    #[test]
    fn render_svg_blank_wall_has_no_paint_rects() {
        let (_vm, engine) = deploy();
        let svg = engine.render_svg(wall(0)).unwrap();
        assert_eq!(svg.matches("<rect").count(), 1); // only background
    }
}
