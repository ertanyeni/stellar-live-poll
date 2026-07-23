#![no_std]
//! LivePoll — a minimal on-chain poll for the Stellar testnet (Soroban).
//!
//! One account = one vote. Each vote updates an on-chain tally and publishes a
//! `vote` event so a frontend can react to results in real time.
use soroban_sdk::{
    contract, contracterror, contractimpl, contractmeta, contracttype, symbol_short, Address, Env,
    String, Symbol, Vec,
};

contractmeta!(key = "name", val = "LivePoll");
contractmeta!(key = "version", val = "0.1.0");
contractmeta!(
    key = "desc",
    val = "One-account-one-vote on-chain poll with live vote events"
);

const VOTE: Symbol = symbol_short!("vote");

// TTL bumps so a long-lived poll's data doesn't archive out from under it.
// Testnet ledgers close ~every 5s → ~17280 ledgers/day.
const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP_THRESHOLD: u32 = 10 * DAY_IN_LEDGERS; // extend when < ~10 days left
const BUMP_AMOUNT: u32 = 45 * DAY_IN_LEDGERS; // ...back out to ~45 days

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Question,
    Options,
    Count(u32),     // option index -> tally
    Voted(Address), // voter -> chosen option
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidOption = 3,
    AlreadyVoted = 4,
    TooFewOptions = 5,
}

#[contract]
pub struct LivePoll;

#[contractimpl]
impl LivePoll {
    /// Configure the poll once. Requires the admin's authorization so the poll
    /// can't be front-run/hijacked before the intended deployer initializes it.
    pub fn init(
        env: Env,
        admin: Address,
        question: String,
        options: Vec<String>,
    ) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Question) {
            return Err(Error::AlreadyInitialized);
        }
        if options.len() < 2 {
            return Err(Error::TooFewOptions);
        }
        admin.require_auth();

        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Question, &question);
        env.storage().instance().set(&DataKey::Options, &options);
        for i in 0..options.len() {
            env.storage().instance().set(&DataKey::Count(i), &0u32);
        }
        env.storage()
            .instance()
            .extend_ttl(BUMP_THRESHOLD, BUMP_AMOUNT);
        Ok(())
    }

    /// Cast a vote for `option`. Requires the voter's authorization and rejects
    /// a second vote from the same account. Returns the option's new tally and
    /// publishes a `("vote", voter) -> (option, new_count)` event.
    pub fn vote(env: Env, voter: Address, option: u32) -> Result<u32, Error> {
        voter.require_auth();

        let options: Vec<String> = env
            .storage()
            .instance()
            .get(&DataKey::Options)
            .ok_or(Error::NotInitialized)?;
        if option >= options.len() {
            return Err(Error::InvalidOption);
        }
        let voted_key = DataKey::Voted(voter.clone());
        if env.storage().persistent().has(&voted_key) {
            return Err(Error::AlreadyVoted);
        }

        let mut count: u32 = env
            .storage()
            .instance()
            .get(&DataKey::Count(option))
            .unwrap_or(0);
        count += 1;
        env.storage().instance().set(&DataKey::Count(option), &count);
        env.storage().persistent().set(&voted_key, &option);

        // Keep both the poll data and this voter's record alive.
        env.storage()
            .persistent()
            .extend_ttl(&voted_key, BUMP_THRESHOLD, BUMP_AMOUNT);
        env.storage()
            .instance()
            .extend_ttl(BUMP_THRESHOLD, BUMP_AMOUNT);

        env.events().publish((VOTE, voter), (option, count));
        Ok(count)
    }

    /// The poll question.
    pub fn question(env: Env) -> String {
        env.storage()
            .instance()
            .get(&DataKey::Question)
            .unwrap_or_else(|| String::from_str(&env, ""))
    }

    /// The list of options.
    pub fn options(env: Env) -> Vec<String> {
        env.storage()
            .instance()
            .get(&DataKey::Options)
            .unwrap_or_else(|| Vec::new(&env))
    }

    /// Current tallies, aligned by index with `options()`.
    pub fn results(env: Env) -> Vec<u32> {
        let options = Self::options(env.clone());
        let mut out = Vec::new(&env);
        for i in 0..options.len() {
            let c: u32 = env
                .storage()
                .instance()
                .get(&DataKey::Count(i))
                .unwrap_or(0);
            out.push_back(c);
        }
        out
    }

    /// Whether `voter` has already voted.
    pub fn has_voted(env: Env, voter: Address) -> bool {
        env.storage().persistent().has(&DataKey::Voted(voter))
    }
}

mod test;
