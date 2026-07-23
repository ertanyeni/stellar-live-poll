#![cfg(test)]

use super::*;
use soroban_sdk::{testutils::Address as _, vec, Address, Env, String};

fn setup(env: &Env) -> (LivePollClient, Address) {
    env.mock_all_auths();
    let contract_id = env.register(LivePoll, ());
    let client = LivePollClient::new(env, &contract_id);
    let admin = Address::generate(env);
    client.init(
        &admin,
        &String::from_str(env, "Best network to build global payments on?"),
        &vec![
            env,
            String::from_str(env, "Stellar"),
            String::from_str(env, "Other"),
        ],
    );
    (client, admin)
}

#[test]
fn init_sets_question_and_zero_tallies() {
    let env = Env::default();
    let (client, _admin) = setup(&env);
    assert_eq!(
        client.question(),
        String::from_str(&env, "Best network to build global payments on?")
    );
    assert_eq!(client.results(), vec![&env, 0u32, 0u32]);
}

#[test]
fn vote_increments_tally_and_marks_voter() {
    let env = Env::default();
    let (client, _admin) = setup(&env);
    let alice = Address::generate(&env);

    assert_eq!(client.vote(&alice, &0), 1);
    assert_eq!(client.results(), vec![&env, 1u32, 0u32]);
    assert!(client.has_voted(&alice));
}

#[test]
fn double_vote_is_rejected() {
    let env = Env::default();
    let (client, _admin) = setup(&env);
    let alice = Address::generate(&env);

    client.vote(&alice, &0);
    let err = client.try_vote(&alice, &1);
    assert_eq!(err, Err(Ok(Error::AlreadyVoted)));
    // tally unchanged after the rejected second vote
    assert_eq!(client.results(), vec![&env, 1u32, 0u32]);
}

#[test]
fn invalid_option_is_rejected() {
    let env = Env::default();
    let (client, _admin) = setup(&env);
    let bob = Address::generate(&env);

    let err = client.try_vote(&bob, &9);
    assert_eq!(err, Err(Ok(Error::InvalidOption)));
}

#[test]
fn cannot_init_twice() {
    let env = Env::default();
    let (client, admin) = setup(&env);
    let err = client.try_init(
        &admin,
        &String::from_str(&env, "again"),
        &vec![
            &env,
            String::from_str(&env, "a"),
            String::from_str(&env, "b"),
        ],
    );
    assert_eq!(err, Err(Ok(Error::AlreadyInitialized)));
}
