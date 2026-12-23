//! Thread Ferry: two sewing orders, possibly one front, two backs.
//!
//! A stitch is thread lying on the front of the fabric between two holes. The
//! needle comes up at `from` and goes down at `to`. Between one stitch and the
//! next, the thread crosses the back from the first stitch's `to` to the next
//! stitch's `from`. The contract compares the two fronts and derives both backs,
//! so a reader never has to trust a caption.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    xdr::ToXdr, BytesN, Env, Vec,
};

/// Holes along each side of the square grid.
pub const GRID: u32 = 8;
/// Most stitches one sewing order may hold.
pub const MAX_STITCHES: u32 = 24;

const LEDGERS_PER_DAY: u32 = 17_280;
/// A published record, the contract and its code are kept live this long.
pub const KEEP_LEDGERS: u32 = 90 * LEDGERS_PER_DAY;
/// Extend again once fewer than this many ledgers remain.
const RENEW_BELOW: u32 = 60 * LEDGERS_PER_DAY;

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Point {
    pub x: u32,
    pub y: u32,
}

/// A directed line between two holes: a stitch on the front, or a crossing on
/// the back.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Segment {
    pub from: Point,
    pub to: Point,
}

impl Segment {
    fn is_diagonal(&self) -> bool {
        self.from.x != self.to.x && self.from.y != self.to.y
    }

    /// The thread as seen from the front, where direction cannot be seen.
    fn seen(&self) -> (u32, u32) {
        let from = self.from.y * GRID + self.from.x;
        let to = self.to.y * GRID + self.to.x;
        (from.min(to), from.max(to))
    }
}

/// Everything the contract derives from two sewing orders.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Comparison {
    pub a: Vec<Segment>,
    pub b: Vec<Segment>,
    /// Both fronts hold the same threads, each the same number of times.
    pub same_front: bool,
    /// Stitches of A that B's front lacks.
    pub only_a: Vec<Segment>,
    /// Stitches of B that A's front lacks.
    pub only_b: Vec<Segment>,
    /// Crossings behind A, in sewing order.
    pub back_a: Vec<Segment>,
    pub back_b: Vec<Segment>,
    /// How many of A's crossings run diagonally.
    pub diagonals_a: u32,
    pub diagonals_b: u32,
}

/// A comparison somebody published, with when it was first stored.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub comparison: Comparison,
    pub ledger: u32,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Key {
    /// The teaching edition fixed when the contract was created.
    Original,
    /// A published comparison, keyed by the SHA-256 of its two sewing orders.
    Drawing(BytesN<32>),
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NoStitches = 1,
    TooManyStitches = 2,
    OffGrid = 3,
    ZeroLength = 4,
}

#[contractevent]
pub struct Published {
    #[topic]
    pub id: BytesN<32>,
    pub same_front: bool,
}

#[contract]
pub struct ThreadFerry;

#[contractimpl]
impl ThreadFerry {
    /// Fixes the original edition. No function can change it afterwards.
    pub fn __constructor(env: Env, a: Vec<Segment>, b: Vec<Segment>) {
        let original = match compare(&env, a, b) {
            Ok(comparison) => comparison,
            Err(error) => panic_with_error!(&env, error),
        };
        env.storage().instance().set(&Key::Original, &original);
        keep_contract_live(&env);
    }

    /// The original edition.
    pub fn original(env: Env) -> Comparison {
        env.storage().instance().get(&Key::Original).unwrap()
    }

    /// Runs the check without storing anything, so it can be simulated for free.
    pub fn check(env: Env, a: Vec<Segment>, b: Vec<Segment>) -> Result<Comparison, Error> {
        compare(&env, a, b)
    }

    /// Runs the check and stores the result for anyone to read. Publishing the
    /// same two sewing orders again returns the same ID and keeps the first
    /// record, so no publisher can overwrite or falsify another's.
    pub fn publish(env: Env, a: Vec<Segment>, b: Vec<Segment>) -> Result<BytesN<32>, Error> {
        let comparison = compare(&env, a, b)?;
        let orders = (comparison.a.clone(), comparison.b.clone());
        let id: BytesN<32> = env.crypto().sha256(&orders.to_xdr(&env)).into();

        let key = Key::Drawing(id.clone());
        let store = env.storage().persistent();
        if !store.has(&key) {
            let same_front = comparison.same_front;
            let record = Record {
                comparison,
                ledger: env.ledger().sequence(),
                timestamp: env.ledger().timestamp(),
            };
            store.set(&key, &record);
            Published {
                id: id.clone(),
                same_front,
            }
            .publish(&env);
        }
        store.extend_ttl(&key, RENEW_BELOW, KEEP_LEDGERS);
        keep_contract_live(&env);
        Ok(id)
    }

    /// A published comparison, if there is one with this ID.
    pub fn read(env: Env, id: BytesN<32>) -> Option<Record> {
        env.storage().persistent().get(&Key::Drawing(id))
    }
}

/// Extends the instance and its code.
fn keep_contract_live(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(RENEW_BELOW, KEEP_LEDGERS);
}

fn compare(env: &Env, a: Vec<Segment>, b: Vec<Segment>) -> Result<Comparison, Error> {
    validate(&a)?;
    validate(&b)?;
    let only_a = unmatched(env, &a, &b);
    let only_b = unmatched(env, &b, &a);
    let back_a = crossings(env, &a);
    let back_b = crossings(env, &b);
    Ok(Comparison {
        same_front: only_a.is_empty() && only_b.is_empty(),
        diagonals_a: diagonals(&back_a),
        diagonals_b: diagonals(&back_b),
        a,
        b,
        only_a,
        only_b,
        back_a,
        back_b,
    })
}

fn validate(order: &Vec<Segment>) -> Result<(), Error> {
    if order.is_empty() {
        return Err(Error::NoStitches);
    }
    if order.len() > MAX_STITCHES {
        return Err(Error::TooManyStitches);
    }
    for stitch in order.iter() {
        let on_grid = |p: Point| p.x < GRID && p.y < GRID;
        if !on_grid(stitch.from) || !on_grid(stitch.to) {
            return Err(Error::OffGrid);
        }
        if stitch.from == stitch.to {
            return Err(Error::ZeroLength);
        }
    }
    Ok(())
}

/// The stitches of `order` left over after pairing each with one thread of
/// `other`. Both must already be validated.
fn unmatched(env: &Env, order: &Vec<Segment>, other: &Vec<Segment>) -> Vec<Segment> {
    // No valid thread equals (0, 0), so it marks an empty or paired slot.
    let mut threads = [(0, 0); MAX_STITCHES as usize];
    for (slot, stitch) in threads.iter_mut().zip(other.iter()) {
        *slot = stitch.seen();
    }
    let mut left_over = Vec::new(env);
    for stitch in order.iter() {
        let seen = stitch.seen();
        match threads.iter_mut().find(|thread| **thread == seen) {
            Some(partner) => *partner = (0, 0),
            None => left_over.push_back(stitch),
        }
    }
    left_over
}

/// From where each stitch goes down to where the next one comes up. A crossing
/// whose two ends are the same hole means the thread does not travel.
fn crossings(env: &Env, order: &Vec<Segment>) -> Vec<Segment> {
    let mut back = Vec::new(env);
    let mut previous: Option<Segment> = None;
    for stitch in order.iter() {
        if let Some(last) = previous {
            back.push_back(Segment {
                from: last.to,
                to: stitch.from,
            });
        }
        previous = Some(stitch);
    }
    back
}

fn diagonals(back: &Vec<Segment>) -> u32 {
    back.iter().filter(Segment::is_diagonal).count() as u32
}
