use super::*;
use soroban_sdk::testutils::storage::Persistent as _;
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{IntoVal, Val, Vec};

const TWO_USDC: i128 = 20_000_000;

struct Fixture {
    e: Env,
    contract: Address,
    asset: Address,
    admin: Address,
    coordinator: Address,
    payer: Address,
    jurors: [Address; 9],
    case_id: BytesN<32>,
}

impl Fixture {
    fn new() -> Self {
        Self::with_min_ttl(None)
    }

    fn with_min_ttl(min_ttl: Option<u32>) -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().with_mut(|l| {
            l.timestamp = 1000;
            if let Some(ttl) = min_ttl {
                l.min_persistent_entry_ttl = ttl;
            }
        });
        let issuer = Address::generate(&e);
        let sac = e.register_stellar_asset_contract_v2(issuer);
        sac.issuer()
            .set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
        let asset = sac.address();
        let admin = Address::generate(&e);
        let coordinator = Address::generate(&e);
        let payer = Address::generate(&e);
        let contract = e.register(
            VPayJuryContract,
            (asset.clone(), coordinator.clone(), admin.clone()),
        );

        let sac_client = token::StellarAssetClient::new(&e, &asset);
        sac_client.mint(&payer, &1_000_000_000);

        let jurors = core::array::from_fn(|_| {
            let addr = Address::generate(&e);
            sac_client.mint(&addr, &100_000_000);
            addr
        });
        let case_id = BytesN::from_array(&e, &[7u8; 32]);

        Self {
            e,
            contract,
            asset,
            admin,
            coordinator,
            payer,
            jurors,
            case_id,
        }
    }

    fn c(&self) -> VPayJuryContractClient<'_> {
        VPayJuryContractClient::new(&self.e, &self.contract)
    }

    fn balance(&self, addr: &Address) -> i128 {
        token::Client::new(&self.e, &self.asset).balance(addr)
    }

    fn salt(&self, tag: u8) -> BytesN<32> {
        BytesN::from_array(&self.e, &[tag; 32])
    }

    fn commitment(&self, case_id: &BytesN<32>, side: u32, salt: &BytesN<32>) -> BytesN<32> {
        let mut preimage = [0u8; 65];
        preimage[0..32].copy_from_slice(&case_id.to_array());
        preimage[32] = side as u8;
        preimage[33..65].copy_from_slice(&salt.to_array());
        let bytes = Bytes::from_slice(&self.e, &preimage);
        self.e.crypto().sha256(&bytes).into()
    }

    fn mock_auth(&self, who: &Address, fn_name: &str, args: Vec<Val>) {
        self.e.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: &self.contract,
                fn_name,
                args,
                sub_invokes: &[],
            },
        }]);
    }
}

#[contract]
struct SixDecimalToken;

#[contractimpl]
impl SixDecimalToken {
    pub fn decimals(_e: Env) -> u32 {
        6
    }
}

#[test]
#[should_panic(expected = "Error(Contract, #3)")]
fn deployment_rejects_non_seven_decimal_token() {
    let e = Env::default();
    let token = e.register(SixDecimalToken, ());
    let coordinator = Address::generate(&e);
    let admin = Address::generate(&e);
    e.register(VPayJuryContract, (token, coordinator, admin));
}

#[test]
#[should_panic(expected = "Error(Contract, #3)")]
fn deployment_rejects_duplicate_coordinator_and_admin() {
    let e = Env::default();
    let issuer = Address::generate(&e);
    let asset = e.register_stellar_asset_contract_v2(issuer).address();
    let same = Address::generate(&e);
    e.register(VPayJuryContract, (asset, same.clone(), same));
}

#[test]
fn version_and_admin_controls() {
    let f = Fixture::new();
    assert_eq!(f.c().version(), 1);
    assert!(!f.c().is_paused());
    let cfg = f.c().settings();
    assert_eq!(cfg.token, f.asset);
    assert_eq!(cfg.coordinator, f.coordinator);
    assert_eq!(cfg.admin, f.admin);

    // Non-admin cannot pause or rotate coordinator.
    let outsider = Address::generate(&f.e);
    let next_coord = Address::generate(&f.e);
    f.mock_auth(&f.coordinator, "set_paused", (true,).into_val(&f.e));
    assert!(f.c().try_set_paused(&true).is_err());
    f.mock_auth(&outsider, "set_coordinator", (next_coord.clone(),).into_val(&f.e));
    assert!(f.c().try_set_coordinator(&next_coord).is_err());

    // Admin cannot set coordinator to admin, token, or contract itself.
    f.e.mock_all_auths();
    assert!(f.c().try_set_coordinator(&f.admin).is_err());
    assert!(f.c().try_set_coordinator(&f.asset).is_err());
    assert!(f.c().try_set_coordinator(&f.contract).is_err());

    // Admin can rotate coordinator.
    f.mock_auth(&f.admin, "set_coordinator", (next_coord.clone(),).into_val(&f.e));
    f.c().set_coordinator(&next_coord);
    assert_eq!(f.c().settings().coordinator, next_coord);

    // Pausing blocks new stake_vote calls.
    f.mock_auth(&f.admin, "set_paused", (true,).into_val(&f.e));
    f.c().set_paused(&true);
    assert!(f.c().is_paused());

    f.e.mock_all_auths();
    let s0 = f.salt(1);
    let c0 = f.commitment(&f.case_id, SIDE_BUYER, &s0);
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &f.jurors[0], &TWO_USDC, &c0)
        .is_err());

    f.c().set_paused(&false);
    f.c().stake_vote(&f.case_id, &f.jurors[0], &TWO_USDC, &c0);
    assert_eq!(f.balance(&f.contract), TWO_USDC);

    // Pausing must not block reveal_and_settle or claim on existing stakes.
    f.c().set_paused(&true);
    let mut reveals = Vec::new(&f.e);
    reveals.push_back(RevealInput {
        juror: f.jurors[0].clone(),
        side: SIDE_BUYER,
        salt: s0,
    });
    f.c().reveal_and_settle(&f.case_id, &reveals);
    assert_eq!(f.c().claim(&f.case_id, &f.jurors[0]), TWO_USDC);
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn stake_vote_requires_auth_and_prevents_double_vote() {
    let f = Fixture::new();
    let salt = f.salt(11);
    let commit = f.commitment(&f.case_id, SIDE_BUYER, &salt);

    // Zero auths rejected.
    f.e.set_auths(&[]);
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &f.jurors[0], &TWO_USDC, &commit)
        .is_err());
    assert_eq!(f.balance(&f.contract), 0);

    // Invalid amounts or forbidden juror addresses rejected.
    f.e.mock_all_auths();
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &f.jurors[0], &0, &commit)
        .is_err());
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &f.jurors[0], &(-1), &commit)
        .is_err());
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &f.coordinator, &TWO_USDC, &commit)
        .is_err());
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &f.contract, &TWO_USDC, &commit)
        .is_err());

    // Valid stake_vote transfers 2 USDC and records VoteEntry + CaseState.
    f.c().stake_vote(&f.case_id, &f.jurors[0], &TWO_USDC, &commit);
    assert_eq!(f.balance(&f.jurors[0]), 100_000_000 - TWO_USDC);
    assert_eq!(f.balance(&f.contract), TWO_USDC);

    let vote = f.c().get_vote(&f.case_id, &f.jurors[0]);
    assert_eq!(vote.amount, TWO_USDC);
    assert_eq!(vote.commitment, commit);

    let case = f.c().get_case(&f.case_id);
    assert!(!case.settled);
    assert_eq!(case.total_staked, TWO_USDC);
    assert_eq!(case.jurors.len(), 1);

    // Duplicate vote on same case by same juror is rejected.
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &f.jurors[0], &TWO_USDC, &commit)
        .is_err());
    assert_eq!(f.balance(&f.contract), TWO_USDC);
}

#[test]
fn reveal_and_settle_6_3_split_and_claim_prevents_double_claim() {
    let f = Fixture::new();
    let mut reveals = Vec::new(&f.e);

    for (idx, juror) in f.jurors.iter().enumerate() {
        let side = if idx < 6 { SIDE_BUYER } else { SIDE_SELLER };
        let salt = f.salt((idx + 10) as u8);
        let commit = f.commitment(&f.case_id, side, &salt);
        f.c().stake_vote(&f.case_id, juror, &TWO_USDC, &commit);
        reveals.push_back(RevealInput {
            juror: juror.clone(),
            side,
            salt,
        });
    }

    assert_eq!(f.balance(&f.contract), 9 * TWO_USDC);

    // Non-coordinator cannot call reveal_and_settle.
    f.mock_auth(
        &f.admin,
        "reveal_and_settle",
        (f.case_id.clone(), reveals.clone()).into_val(&f.e),
    );
    assert!(f.c().try_reveal_and_settle(&f.case_id, &reveals).is_err());

    // Coordinator settles 6-3 split.
    f.mock_auth(
        &f.coordinator,
        "reveal_and_settle",
        (f.case_id.clone(), reveals.clone()).into_val(&f.e),
    );
    f.c().reveal_and_settle(&f.case_id, &reveals);

    let case = f.c().get_case(&f.case_id);
    assert!(case.settled);
    assert_eq!(case.winner_side, SIDE_BUYER);
    assert_eq!(case.winner_count, 6);
    assert_eq!(case.loser_staked, 3 * TWO_USDC);
    assert_eq!(case.total_staked, 9 * TWO_USDC);

    // Each of the 6 winners receives 2 USDC + (6 USDC / 6) = 3 USDC.
    for idx in 0..6 {
        assert_eq!(f.c().claimable(&f.case_id, &f.jurors[idx]), 30_000_000);
    }
    // Losers receive 0 and cannot claim.
    f.e.mock_all_auths();
    for idx in 6..9 {
        assert_eq!(f.c().claimable(&f.case_id, &f.jurors[idx]), 0);
        assert!(f.c().try_claim(&f.case_id, &f.jurors[idx]).is_err());
    }

    // Cannot vote or settle again after settlement.
    let late_juror = Address::generate(&f.e);
    token::StellarAssetClient::new(&f.e, &f.asset).mint(&late_juror, &TWO_USDC);
    let late_commit = f.commitment(&f.case_id, SIDE_BUYER, &f.salt(99));
    assert!(f
        .c()
        .try_stake_vote(&f.case_id, &late_juror, &TWO_USDC, &late_commit)
        .is_err());
    assert!(f.c().try_reveal_and_settle(&f.case_id, &reveals).is_err());

    // Wrong caller cannot claim winner's reward.
    f.mock_auth(
        &f.jurors[1],
        "claim",
        (f.case_id.clone(), f.jurors[0].clone()).into_val(&f.e),
    );
    assert!(f.c().try_claim(&f.case_id, &f.jurors[0]).is_err());

    // Winners claim and double-claim is rejected.
    for idx in 0..6 {
        let j = &f.jurors[idx];
        f.mock_auth(j, "claim", (f.case_id.clone(), j.clone()).into_val(&f.e));
        let paid = f.c().claim(&f.case_id, j);
        assert_eq!(paid, 30_000_000);
        assert_eq!(f.balance(j), 110_000_000);
        assert_eq!(f.c().claimable(&f.case_id, j), 0);
        assert!(f.c().try_claim(&f.case_id, j).is_err());
    }

    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn reveal_and_settle_9_0_unanimous_and_extra_fee_pool_hook() {
    // Case A: 9-0 unanimous with zero extra_fee_pool -> each winner gets exact 2 USDC back.
    let f = Fixture::new();
    let mut reveals_a = Vec::new(&f.e);
    for (idx, juror) in f.jurors.iter().enumerate() {
        let salt = f.salt((idx + 20) as u8);
        let commit = f.commitment(&f.case_id, SIDE_SELLER, &salt);
        f.c().stake_vote(&f.case_id, juror, &TWO_USDC, &commit);
        reveals_a.push_back(RevealInput {
            juror: juror.clone(),
            side: SIDE_SELLER,
            salt,
        });
    }
    f.c().reveal_and_settle(&f.case_id, &reveals_a);
    let case_a = f.c().get_case(&f.case_id);
    assert_eq!(case_a.winner_side, SIDE_SELLER);
    assert_eq!(case_a.winner_count, 9);
    assert_eq!(case_a.loser_staked, 0);

    for juror in &f.jurors {
        assert_eq!(f.c().claimable(&f.case_id, juror), TWO_USDC);
        assert_eq!(f.c().claim(&f.case_id, juror), TWO_USDC);
        assert_eq!(f.balance(juror), 100_000_000);
    }
    assert_eq!(f.balance(&f.contract), 0);

    // Case B: 9-0 unanimous with 1 USDC extra_fee_pool (10_000_000 stroops -> 1_111_111 each, +1 to idx 0).
    let case_b = BytesN::from_array(&f.e, &[8u8; 32]);
    assert!(f
        .c()
        .try_deposit_fee_pool(&case_b, &f.payer, &0)
        .is_err());
    f.c().deposit_fee_pool(&case_b, &f.payer, &10_000_000);
    assert_eq!(f.c().get_case(&case_b).extra_fee_pool, 10_000_000);

    let mut reveals_b = Vec::new(&f.e);
    for (idx, juror) in f.jurors.iter().enumerate() {
        let salt = f.salt((idx + 40) as u8);
        let commit = f.commitment(&case_b, SIDE_BUYER, &salt);
        f.c().stake_vote(&case_b, juror, &TWO_USDC, &commit);
        reveals_b.push_back(RevealInput {
            juror: juror.clone(),
            side: SIDE_BUYER,
            salt,
        });
    }

    f.c().reveal_and_settle(&case_b, &reveals_b);
    // Settled case rejects further fee pool deposits.
    assert!(f
        .c()
        .try_deposit_fee_pool(&case_b, &f.payer, &1_000_000)
        .is_err());

    for (idx, juror) in f.jurors.iter().enumerate() {
        let expected = TWO_USDC + 1_111_111 + if idx == 0 { 1 } else { 0 };
        assert_eq!(f.c().claimable(&case_b, juror), expected);
        assert_eq!(f.c().claim(&case_b, juror), expected);
    }
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn reveal_rejects_bad_salt_wrong_side_duplicate_and_tie() {
    let f = Fixture::new();
    let mut salts = Vec::new(&f.e);

    // 8 jurors stake: 4 BUYER, 4 SELLER (so we can also test tie).
    for idx in 0..8 {
        let side = if idx < 4 { SIDE_BUYER } else { SIDE_SELLER };
        let salt = f.salt((idx + 50) as u8);
        let commit = f.commitment(&f.case_id, side, &salt);
        f.c().stake_vote(&f.case_id, &f.jurors[idx], &TWO_USDC, &commit);
        salts.push_back(salt);
    }

    // Empty reveals rejected.
    let empty: Vec<RevealInput> = Vec::new(&f.e);
    assert!(f.c().try_reveal_and_settle(&f.case_id, &empty).is_err());

    // Bad salt rejected.
    let mut bad_salt_reveals = Vec::new(&f.e);
    for idx in 0..8 {
        let side = if idx < 4 { SIDE_BUYER } else { SIDE_SELLER };
        let salt = if idx == 0 {
            f.salt(250)
        } else {
            salts.get(idx as u32).unwrap()
        };
        bad_salt_reveals.push_back(RevealInput {
            juror: f.jurors[idx].clone(),
            side,
            salt,
        });
    }
    assert!(f
        .c()
        .try_reveal_and_settle(&f.case_id, &bad_salt_reveals)
        .is_err());
    assert!(!f.c().get_case(&f.case_id).settled);

    // Wrong side rejected (flipping juror 4 from SELLER to BUYER fails commitment check).
    let mut wrong_side_reveals = Vec::new(&f.e);
    for idx in 0..8 {
        let side = if idx <= 4 { SIDE_BUYER } else { SIDE_SELLER };
        wrong_side_reveals.push_back(RevealInput {
            juror: f.jurors[idx].clone(),
            side,
            salt: salts.get(idx as u32).unwrap(),
        });
    }
    assert!(f
        .c()
        .try_reveal_and_settle(&f.case_id, &wrong_side_reveals)
        .is_err());

    // Invalid side value (3) rejected.
    let mut invalid_side_reveals = Vec::new(&f.e);
    invalid_side_reveals.push_back(RevealInput {
        juror: f.jurors[0].clone(),
        side: 3,
        salt: salts.get(0).unwrap(),
    });
    assert!(f
        .c()
        .try_reveal_and_settle(&f.case_id, &invalid_side_reveals)
        .is_err());

    // Duplicate juror in reveals rejected.
    let mut dup_reveals = Vec::new(&f.e);
    dup_reveals.push_back(RevealInput {
        juror: f.jurors[0].clone(),
        side: SIDE_BUYER,
        salt: salts.get(0).unwrap(),
    });
    dup_reveals.push_back(RevealInput {
        juror: f.jurors[0].clone(),
        side: SIDE_BUYER,
        salt: salts.get(0).unwrap(),
    });
    assert!(f
        .c()
        .try_reveal_and_settle(&f.case_id, &dup_reveals)
        .is_err());

    // Non-voting juror in reveals rejected.
    let mut non_voter_reveals = Vec::new(&f.e);
    non_voter_reveals.push_back(RevealInput {
        juror: f.jurors[8].clone(),
        side: SIDE_BUYER,
        salt: f.salt(99),
    });
    assert!(f
        .c()
        .try_reveal_and_settle(&f.case_id, &non_voter_reveals)
        .is_err());

    // Tie (4 BUYER vs 4 SELLER) rejected.
    let mut tie_reveals = Vec::new(&f.e);
    for idx in 0..8 {
        let side = if idx < 4 { SIDE_BUYER } else { SIDE_SELLER };
        tie_reveals.push_back(RevealInput {
            juror: f.jurors[idx].clone(),
            side,
            salt: salts.get(idx as u32).unwrap(),
        });
    }
    assert!(f
        .c()
        .try_reveal_and_settle(&f.case_id, &tie_reveals)
        .is_err());
    assert!(!f.c().get_case(&f.case_id).settled);
}

#[test]
fn non_revealer_is_slashed_and_frozen_claim_recovers() {
    let f = Fixture::new();
    let mut reveals = Vec::new(&f.e);

    // 9 jurors stake: 0..4 BUYER, 4..7 SELLER, 7..9 fail to reveal (timed out).
    for (idx, juror) in f.jurors.iter().enumerate() {
        let side = if idx < 4 { SIDE_BUYER } else { SIDE_SELLER };
        let salt = f.salt((idx + 70) as u8);
        let commit = f.commitment(&f.case_id, side, &salt);
        f.c().stake_vote(&f.case_id, juror, &TWO_USDC, &commit);
        if idx < 7 {
            reveals.push_back(RevealInput {
                juror: juror.clone(),
                side,
                salt,
            });
        }
    }

    // Freeze juror 0 before settlement; claim allocation still succeeds.
    let sac_admin = token::StellarAssetClient::new(&f.e, &f.asset);
    sac_admin.set_authorized(&f.jurors[0], &false);

    f.c().reveal_and_settle(&f.case_id, &reveals);
    let case = f.c().get_case(&f.case_id);
    assert_eq!(case.winner_side, SIDE_BUYER);
    assert_eq!(case.winner_count, 4);
    assert_eq!(case.loser_staked, 5 * TWO_USDC);

    // 4 winners each get 2 USDC + (10 USDC / 4) = 4.5 USDC (45_000_000).
    for idx in 0..4 {
        assert_eq!(f.c().claimable(&f.case_id, &f.jurors[idx]), 45_000_000);
    }
    // Both losers and non-revealers get 0.
    for idx in 4..9 {
        assert_eq!(f.c().claimable(&f.case_id, &f.jurors[idx]), 0);
    }

    // Frozen winner fails to claim, but claim entry remains intact until reauthorized.
    assert!(f.c().try_claim(&f.case_id, &f.jurors[0]).is_err());
    assert_eq!(f.c().claimable(&f.case_id, &f.jurors[0]), 45_000_000);

    sac_admin.set_authorized(&f.jurors[0], &true);
    for idx in 0..4 {
        assert_eq!(f.c().claim(&f.case_id, &f.jurors[idx]), 45_000_000);
    }
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn maintain_extends_case_vote_and_claim_ttls() {
    let f = Fixture::with_min_ttl(Some(518_400));
    let salt = f.salt(88);
    let commit = f.commitment(&f.case_id, SIDE_BUYER, &salt);
    f.c().stake_vote(&f.case_id, &f.jurors[0], &TWO_USDC, &commit);

    let mut reveals = Vec::new(&f.e);
    reveals.push_back(RevealInput {
        juror: f.jurors[0].clone(),
        side: SIDE_BUYER,
        salt,
    });
    f.c().reveal_and_settle(&f.case_id, &reveals);

    f.e.ledger().with_mut(|l| l.sequence_number += 300_000);
    let (case_before, vote_before, claim_before) = f.e.as_contract(&f.contract, || {
        (
            f.e.storage()
                .persistent()
                .get_ttl(&JuryKey::Case(f.case_id.clone())),
            f.e.storage()
                .persistent()
                .get_ttl(&JuryKey::Vote(f.case_id.clone(), f.jurors[0].clone())),
            f.e.storage()
                .persistent()
                .get_ttl(&JuryKey::Claim(f.case_id.clone(), f.jurors[0].clone())),
        )
    });

    f.c().maintain(&f.case_id);

    let (case_after, vote_after, claim_after) = f.e.as_contract(&f.contract, || {
        (
            f.e.storage()
                .persistent()
                .get_ttl(&JuryKey::Case(f.case_id.clone())),
            f.e.storage()
                .persistent()
                .get_ttl(&JuryKey::Vote(f.case_id.clone(), f.jurors[0].clone())),
            f.e.storage()
                .persistent()
                .get_ttl(&JuryKey::Claim(f.case_id.clone(), f.jurors[0].clone())),
        )
    });

    assert!(case_after > case_before);
    assert!(vote_after > vote_before);
    assert!(claim_after > claim_before);
}
