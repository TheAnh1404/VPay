#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short, token,
    Address, Bytes, BytesN, Env, Map, Vec,
};

const STELLAR_ASSET_DECIMALS: u32 = 7;
const SIDE_BUYER: u32 = 1;
const SIDE_SELLER: u32 = 2;

#[contract]
pub struct VPayJuryContract;

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub token: Address,
    pub coordinator: Address,
    pub admin: Address,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct CaseState {
    pub settled: bool,
    pub winner_side: u32,
    pub total_staked: i128,
    pub extra_fee_pool: i128,
    pub winner_count: u32,
    pub loser_staked: i128,
    pub jurors: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct VoteEntry {
    pub amount: i128,
    pub commitment: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct RevealInput {
    pub juror: Address,
    pub side: u32,
    pub salt: BytesN<32>,
}

#[contracttype]
#[derive(Clone)]
pub enum JuryKey {
    Case(BytesN<32>),
    Vote(BytesN<32>, Address),
    Claim(BytesN<32>, Address),
}

#[contracttype]
#[derive(Clone)]
pub struct SettledEvent {
    pub winner_side: u32,
    pub total_staked: i128,
    pub extra_fee_pool: i128,
    pub winner_count: u32,
    pub loser_staked: i128,
    pub reward_pool: i128,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    Missing = 1,
    Conflict = 2,
    Invalid = 3,
    Forbidden = 4,
    Overflow = 5,
}

fn check(e: &Env, condition: bool, err: Error) {
    if !condition {
        panic_with_error!(e, err);
    }
}

fn config(e: &Env) -> Config {
    e.storage().instance().get(&symbol_short!("config")).unwrap()
}

fn paused(e: &Env) -> bool {
    e.storage()
        .instance()
        .get(&symbol_short!("paused"))
        .unwrap_or(false)
}

fn ttl_target(e: &Env) -> u32 {
    e.storage().max_ttl().min(518_400)
}

fn extend_instance(e: &Env) {
    let target = ttl_target(e);
    e.storage().instance().extend_ttl(target / 2, target);
}

fn extend_persistent(e: &Env, key: &JuryKey) {
    let target = ttl_target(e);
    e.storage().persistent().extend_ttl(key, target / 2, target);
}

fn load_case(e: &Env, case_id: &BytesN<32>) -> CaseState {
    e.storage()
        .persistent()
        .get(&JuryKey::Case(case_id.clone()))
        .unwrap_or_else(|| panic_with_error!(e, Error::Missing))
}

fn save_case(e: &Env, case_id: &BytesN<32>, state: &CaseState) {
    let key = JuryKey::Case(case_id.clone());
    e.storage().persistent().set(&key, state);
    extend_instance(e);
    extend_persistent(e, &key);
}

fn load_vote(e: &Env, case_id: &BytesN<32>, juror: &Address) -> VoteEntry {
    e.storage()
        .persistent()
        .get(&JuryKey::Vote(case_id.clone(), juror.clone()))
        .unwrap_or_else(|| panic_with_error!(e, Error::Missing))
}

/// Computes the 65-byte SHA-256 vote commitment:
/// `SHA-256(case_id [32B] || side [1B: 1=BUYER, 2=SELLER] || salt [32B])`.
fn compute_commitment(
    e: &Env,
    case_id: &BytesN<32>,
    side: u32,
    salt: &BytesN<32>,
) -> BytesN<32> {
    let mut preimage = [0u8; 65];
    preimage[0..32].copy_from_slice(&case_id.to_array());
    preimage[32] = side as u8;
    preimage[33..65].copy_from_slice(&salt.to_array());
    let bytes = Bytes::from_slice(e, &preimage);
    e.crypto().sha256(&bytes).into()
}

#[contractimpl]
impl VPayJuryContract {
    pub fn __constructor(e: Env, token: Address, coordinator: Address, admin: Address) {
        let vault = e.current_contract_address();
        check(
            &e,
            coordinator != admin
                && coordinator != vault
                && admin != vault
                && token != coordinator
                && token != admin
                && token != vault,
            Error::Invalid,
        );
        check(
            &e,
            matches!(
                token::Client::new(&e, &token).try_decimals(),
                Ok(Ok(STELLAR_ASSET_DECIMALS))
            ),
            Error::Invalid,
        );
        e.storage().instance().set(
            &symbol_short!("config"),
            &Config {
                token,
                coordinator,
                admin,
            },
        );
        e.storage().instance().set(&symbol_short!("paused"), &false);
        extend_instance(&e);
    }

    pub fn version(_e: Env) -> u32 {
        1
    }

    pub fn is_paused(e: Env) -> bool {
        paused(&e)
    }

    pub fn settings(e: Env) -> Config {
        config(&e)
    }

    pub fn set_paused(e: Env, is_paused: bool) {
        config(&e).admin.require_auth();
        e.storage()
            .instance()
            .set(&symbol_short!("paused"), &is_paused);
        extend_instance(&e);
        e.events()
            .publish((symbol_short!("admin"), symbol_short!("paused")), is_paused);
    }

    pub fn set_coordinator(e: Env, new_coordinator: Address) {
        let mut c = config(&e);
        c.admin.require_auth();
        check(
            &e,
            new_coordinator != c.admin
                && new_coordinator != c.token
                && new_coordinator != e.current_contract_address(),
            Error::Invalid,
        );
        c.coordinator = new_coordinator.clone();
        e.storage().instance().set(&symbol_short!("config"), &c);
        extend_instance(&e);
        e.events().publish(
            (symbol_short!("admin"), symbol_short!("coord")),
            new_coordinator,
        );
    }

    pub fn get_case(e: Env, case_id: BytesN<32>) -> CaseState {
        load_case(&e, &case_id)
    }

    pub fn get_vote(e: Env, case_id: BytesN<32>, juror: Address) -> VoteEntry {
        load_vote(&e, &case_id, &juror)
    }

    pub fn claimable(e: Env, case_id: BytesN<32>, juror: Address) -> i128 {
        e.storage()
            .persistent()
            .get(&JuryKey::Claim(case_id, juror))
            .unwrap_or(0)
    }

    pub fn maintain(e: Env, case_id: BytesN<32>) {
        let state = load_case(&e, &case_id);
        extend_instance(&e);
        extend_persistent(&e, &JuryKey::Case(case_id.clone()));
        for juror in state.jurors.iter() {
            let vote_key = JuryKey::Vote(case_id.clone(), juror.clone());
            if e.storage().persistent().has(&vote_key) {
                extend_persistent(&e, &vote_key);
            }
            let claim_key = JuryKey::Claim(case_id.clone(), juror);
            if e.storage().persistent().has(&claim_key) {
                extend_persistent(&e, &claim_key);
            }
        }
    }

    /// Records an unlimited-arbitrator, zero-stake vote commitment by signing the contract.
    /// Does not transfer tokens and does not store a voter list or count in `CaseState`
    /// so vote counts remain hidden during the voting window.
    pub fn cast_vote(
        e: Env,
        case_id: BytesN<32>,
        juror: Address,
        commitment: BytesN<32>,
    ) {
        check(&e, !paused(&e), Error::Conflict);
        let c = config(&e);
        let vault = e.current_contract_address();
        check(
            &e,
            juror != vault && juror != c.token && juror != c.coordinator && juror != c.admin,
            Error::Invalid,
        );

        c.coordinator.require_auth();
        juror.require_auth();

        let case_key = JuryKey::Case(case_id.clone());
        let state: CaseState =
            e.storage()
                .persistent()
                .get(&case_key)
                .unwrap_or_else(|| CaseState {
                    settled: false,
                    winner_side: 0,
                    total_staked: 0,
                    extra_fee_pool: 0,
                    winner_count: 0,
                    loser_staked: 0,
                    jurors: Vec::new(&e),
                });
        check(&e, !state.settled, Error::Conflict);

        let vote_key = JuryKey::Vote(case_id.clone(), juror.clone());
        check(&e, !e.storage().persistent().has(&vote_key), Error::Conflict);

        let entry = VoteEntry {
            amount: 0,
            commitment: commitment.clone(),
        };
        e.storage().persistent().set(&vote_key, &entry);
        extend_persistent(&e, &vote_key);

        save_case(&e, &case_id, &state);

        e.events()
            .publish((symbol_short!("voted"), case_id, juror), commitment);
    }

    /// Placeholder hook for future fee deposits into `case.extra_fee_pool`.
    pub fn deposit_fee_pool(e: Env, case_id: BytesN<32>, payer: Address, amount: i128) {
        check(&e, amount > 0, Error::Invalid);
        let c = config(&e);
        let vault = e.current_contract_address();
        check(&e, payer != vault && payer != c.token, Error::Invalid);

        c.coordinator.require_auth();
        payer.require_auth();

        let case_key = JuryKey::Case(case_id.clone());
        let mut state: CaseState =
            e.storage()
                .persistent()
                .get(&case_key)
                .unwrap_or_else(|| CaseState {
                    settled: false,
                    winner_side: 0,
                    total_staked: 0,
                    extra_fee_pool: 0,
                    winner_count: 0,
                    loser_staked: 0,
                    jurors: Vec::new(&e),
                });
        check(&e, !state.settled, Error::Conflict);

        state.extra_fee_pool = state
            .extra_fee_pool
            .checked_add(amount)
            .unwrap_or_else(|| panic_with_error!(&e, Error::Overflow));

        token::Client::new(&e, &c.token).transfer(&payer, &vault, &amount);
        save_case(&e, &case_id, &state);

        e.events()
            .publish((symbol_short!("fee_pool"), case_id, payer), amount);
    }

    /// Verifies revealed votes against stored SHA-256 commitments, rejects ties,
    /// and settles the case on-chain without requiring staked funds.
    pub fn reveal_and_settle(e: Env, case_id: BytesN<32>, reveals: Vec<RevealInput>) {
        let c = config(&e);
        c.coordinator.require_auth();

        let mut state = load_case(&e, &case_id);
        check(&e, !state.settled, Error::Conflict);
        check(&e, !reveals.is_empty(), Error::Invalid);

        let mut revealed_sides: Map<Address, u32> = Map::new(&e);
        let mut buyer_votes: u32 = 0;
        let mut seller_votes: u32 = 0;

        for reveal in reveals.iter() {
            check(
                &e,
                reveal.side == SIDE_BUYER || reveal.side == SIDE_SELLER,
                Error::Invalid,
            );
            check(
                &e,
                !revealed_sides.contains_key(reveal.juror.clone()),
                Error::Conflict,
            );

            let vote = load_vote(&e, &case_id, &reveal.juror);
            let expected = compute_commitment(&e, &case_id, reveal.side, &reveal.salt);
            check(&e, expected == vote.commitment, Error::Invalid);

            revealed_sides.set(reveal.juror, reveal.side);
            if reveal.side == SIDE_BUYER {
                buyer_votes = buyer_votes
                    .checked_add(1)
                    .unwrap_or_else(|| panic_with_error!(&e, Error::Overflow));
            } else {
                seller_votes = seller_votes
                    .checked_add(1)
                    .unwrap_or_else(|| panic_with_error!(&e, Error::Overflow));
            }
        }

        check(&e, buyer_votes != seller_votes, Error::Conflict);
        let winner_side = if buyer_votes > seller_votes {
            SIDE_BUYER
        } else {
            SIDE_SELLER
        };

        let winner_count = if winner_side == SIDE_BUYER {
            buyer_votes
        } else {
            seller_votes
        };
        check(&e, winner_count > 0, Error::Invalid);

        let mut loser_staked: i128 = 0;
        let mut reward_pool: i128 = state.extra_fee_pool;

        if state.total_staked > 0 || state.extra_fee_pool > 0 {
            let mut winner_addrs: Vec<Address> = Vec::new(&e);
            let mut winner_stakes: Vec<i128> = Vec::new(&e);

            if !state.jurors.is_empty() {
                for juror in state.jurors.iter() {
                    let vote = load_vote(&e, &case_id, &juror);
                    if revealed_sides.get(juror.clone()) == Some(winner_side) {
                        winner_addrs.push_back(juror);
                        winner_stakes.push_back(vote.amount);
                    } else {
                        loser_staked = loser_staked
                            .checked_add(vote.amount)
                            .unwrap_or_else(|| panic_with_error!(&e, Error::Overflow));
                    }
                }
            } else {
                for reveal in reveals.iter() {
                    if reveal.side == winner_side {
                        winner_addrs.push_back(reveal.juror);
                        winner_stakes.push_back(0);
                    }
                }
            }

            let actual_winners = winner_addrs.len();
            check(&e, actual_winners > 0, Error::Invalid);
            reward_pool = loser_staked
                .checked_add(state.extra_fee_pool)
                .unwrap_or_else(|| panic_with_error!(&e, Error::Overflow));
            let wc = actual_winners as i128;
            let per_winner = reward_pool / wc;
            let rem = reward_pool % wc;

            for idx in 0..actual_winners {
                let winner = winner_addrs.get(idx).unwrap();
                let stake = winner_stakes.get(idx).unwrap();
                let bonus = if (idx as i128) < rem {
                    per_winner
                        .checked_add(1)
                        .unwrap_or_else(|| panic_with_error!(&e, Error::Overflow))
                } else {
                    per_winner
                };
                let payout = stake
                    .checked_add(bonus)
                    .unwrap_or_else(|| panic_with_error!(&e, Error::Overflow));
                if payout > 0 {
                    let claim_key = JuryKey::Claim(case_id.clone(), winner);
                    e.storage().persistent().set(&claim_key, &payout);
                    extend_persistent(&e, &claim_key);
                }
            }
        }

        state.settled = true;
        state.winner_side = winner_side;
        state.winner_count = winner_count;
        state.loser_staked = loser_staked;
        save_case(&e, &case_id, &state);

        e.events().publish(
            (symbol_short!("settled"), case_id),
            SettledEvent {
                winner_side,
                total_staked: state.total_staked,
                extra_fee_pool: state.extra_fee_pool,
                winner_count,
                loser_staked,
                reward_pool,
            },
        );
    }

    /// Transfers the settled claimable payout to the winning `juror` and deletes the claim entry.
    pub fn claim(e: Env, case_id: BytesN<32>, juror: Address) -> i128 {
        juror.require_auth();
        let claim_key = JuryKey::Claim(case_id.clone(), juror.clone());
        let amount: i128 = e
            .storage()
            .persistent()
            .get(&claim_key)
            .unwrap_or_else(|| panic_with_error!(&e, Error::Missing));
        check(&e, amount > 0, Error::Missing);
        e.storage().persistent().remove(&claim_key);

        extend_instance(&e);
        let case_key = JuryKey::Case(case_id.clone());
        if e.storage().persistent().has(&case_key) {
            extend_persistent(&e, &case_key);
        }

        token::Client::new(&e, &config(&e).token).transfer(
            &e.current_contract_address(),
            &juror,
            &amount,
        );
        e.events()
            .publish((symbol_short!("claimed"), case_id, juror), amount);
        amount
    }
}

#[cfg(test)]
mod test;
