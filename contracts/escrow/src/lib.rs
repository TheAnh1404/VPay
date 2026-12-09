#![no_std]

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error,
    symbol_short, token, Address, BytesN, Env};

const STELLAR_ASSET_DECIMALS: u32 = 7;

#[contract]
pub struct VPayEscrowContract;

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub token: Address,
    pub coordinator: Address,
    pub admin: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Offer {
    pub buyer: Address,
    pub seller: Address,
    pub amount: i128,
    pub terms: BytesN<32>,
    pub inspection: u64,
    pub ship_window: u64,
    pub return_window: u64,
    pub fund_until: u64,
}

#[contracttype]
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u32)]
pub enum Phase {
    Funded = 1, Shipped = 2, Inspecting = 3, Disputed = 4, ReturnRequired = 5,
    ReturnInspect = 6, ReturnDisputed = 7, Released = 8, Refunded = 9, Split = 10,
    CancelPending = 11,
}

#[contracttype]
#[derive(Clone)]
pub struct Escrow {
    pub offer: Offer,
    pub phase: Phase,
    pub revision: u32,
    pub since: u64,
    pub deadline: u64,
    pub resolver: Option<Address>,
    pub cancel_at: u64,
    pub case_hash: Option<BytesN<32>>,
    pub decision: Option<BytesN<32>>,
    pub buyer_share: i128,
}

#[contracttype]
#[derive(Clone)]
pub enum ClaimKey {
    Unclaimed(BytesN<32>, Address),
}

#[contracttype]
#[derive(Clone)]
pub struct FundedEvent {
    pub token: Address,
    pub buyer: Address,
    pub seller: Address,
    pub amount: i128,
    pub terms: BytesN<32>,
    pub fund_until: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct SettledEvent {
    pub token: Address,
    pub phase: Phase,
    pub amount: i128,
    pub buyer_share: i128,
    pub seller_share: i128,
    pub buyer_unclaimed: i128,
    pub seller_unclaimed: i128,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error { Missing = 1, Conflict = 2, Invalid = 3, Forbidden = 4, Time = 5 }

fn check(e: &Env, condition: bool, err: Error) {
    if !condition { panic_with_error!(e, err); }
}

fn config(e: &Env) -> Config {
    e.storage().instance().get(&symbol_short!("config")).unwrap()
}

fn paused(e: &Env) -> bool {
    e.storage().instance().get(&symbol_short!("paused")).unwrap_or(false)
}

fn ttl_target(e: &Env) -> u32 {
    e.storage().max_ttl().min(518_400)
}

fn extend_instance(e: &Env) {
    let target = ttl_target(e);
    e.storage().instance().extend_ttl(target / 2, target);
}

fn refresh(e: &Env, id: &BytesN<32>) {
    let target = ttl_target(e);
    e.storage().instance().extend_ttl(target / 2, target);
    e.storage().persistent().extend_ttl(id, target / 2, target);
}

fn extend_unclaimed_ttls(e: &Env, id: &BytesN<32>, buyer: &Address, seller: &Address) {
    let target = ttl_target(e);
    for party in [buyer, seller] {
        let key = ClaimKey::Unclaimed(id.clone(), party.clone());
        if e.storage().persistent().has(&key) {
            e.storage().persistent().extend_ttl(&key, target / 2, target);
        }
    }
}

fn load(e: &Env, id: &BytesN<32>) -> Escrow {
    e.storage().persistent().get(id).unwrap_or_else(|| panic_with_error!(e, Error::Missing))
}

fn save(e: &Env, id: &BytesN<32>, s: &mut Escrow) {
    s.revision = s.revision.checked_add(1).unwrap_or_else(|| panic_with_error!(e, Error::Conflict));
    e.storage().persistent().set(id, s);
    refresh(e, id);
    e.events().publish((symbol_short!("escrow"), id.clone()), (s.revision, s.phase));
}

/// Attempts a direct SAC push transfer; on failure (e.g. missing/frozen trustline),
/// records an unclaimed balance so the counterparty's payout is never blocked.
fn try_payout(
    e: &Env,
    id: &BytesN<32>,
    asset: &token::Client,
    vault: &Address,
    to: &Address,
    amount: i128,
) -> i128 {
    if amount == 0 {
        return 0;
    }
    if matches!(asset.try_transfer(vault, to, &amount), Ok(Ok(()))) {
        return 0;
    }
    let key = ClaimKey::Unclaimed(id.clone(), to.clone());
    let current = e.storage().persistent().get::<_, i128>(&key).unwrap_or(0);
    let next = current.checked_add(amount).unwrap_or_else(|| panic_with_error!(e, Error::Invalid));
    e.storage().persistent().set(&key, &next);
    let target = ttl_target(e);
    e.storage().persistent().extend_ttl(&key, target / 2, target);
    e.events().publish((symbol_short!("unclaimed"), id.clone(), to.clone()), next);
    amount
}

fn pay(e: &Env, id: &BytesN<32>, s: &mut Escrow, buyer_share: i128) {
    check(e, (0..=s.offer.amount).contains(&buyer_share), Error::Invalid);
    let seller_share = s.offer.amount - buyer_share;
    s.phase = if buyer_share == 0 { Phase::Released } else if seller_share == 0 {
        Phase::Refunded
    } else { Phase::Split };
    s.buyer_share = buyer_share;
    s.deadline = 0;
    save(e, id, s);
    let token_addr = config(e).token;
    let asset = token::Client::new(e, &token_addr);
    let vault = e.current_contract_address();
    let buyer_unclaimed = try_payout(e, id, &asset, &vault, &s.offer.buyer, buyer_share);
    let seller_unclaimed = try_payout(e, id, &asset, &vault, &s.offer.seller, seller_share);
    e.events().publish(
        (symbol_short!("settled"), id.clone()),
        SettledEvent {
            token: token_addr,
            phase: s.phase,
            amount: s.offer.amount,
            buyer_share,
            seller_share,
            buyer_unclaimed,
            seller_unclaimed,
        },
    );
}

#[contractimpl]
impl VPayEscrowContract {
    pub fn __constructor(e: Env, token: Address, coordinator: Address, admin: Address) {
        let vault = e.current_contract_address();
        check(&e, coordinator != admin
            && coordinator != vault && admin != vault
            && token != coordinator && token != admin && token != vault, Error::Invalid);
        check(
            &e,
            matches!(token::Client::new(&e, &token).try_decimals(), Ok(Ok(STELLAR_ASSET_DECIMALS))),
            Error::Invalid,
        );
        e.storage().instance().set(&symbol_short!("config"), &Config { token, coordinator, admin });
        e.storage().instance().set(&symbol_short!("paused"), &false);
        extend_instance(&e);
    }

    pub fn version(_e: Env) -> u32 { 2 }
    pub fn is_paused(e: Env) -> bool { paused(&e) }
    pub fn settings(e: Env) -> Config { config(&e) }
    pub fn exists(e: Env, id: BytesN<32>) -> bool { e.storage().persistent().has(&id) }
    pub fn get(e: Env, id: BytesN<32>) -> Escrow { load(&e, &id) }

    pub fn unclaimed(e: Env, id: BytesN<32>, party: Address) -> i128 {
        e.storage().persistent().get(&ClaimKey::Unclaimed(id, party)).unwrap_or(0)
    }

    /// Rotates the coordinator address. Admin-only; rejects admin, token, and contract
    /// vault addresses. Operators should always use a dedicated coordinator account distinct
    /// from active escrow participants (buyer, seller, resolver).
    pub fn set_coordinator(e: Env, new_coordinator: Address) {
        let mut c = config(&e);
        c.admin.require_auth();
        check(&e, new_coordinator != c.admin && new_coordinator != c.token
            && new_coordinator != e.current_contract_address(), Error::Invalid);
        c.coordinator = new_coordinator.clone();
        e.storage().instance().set(&symbol_short!("config"), &c);
        extend_instance(&e);
        e.events().publish((symbol_short!("admin"), symbol_short!("coord")), new_coordinator);
    }

    pub fn set_paused(e: Env, is_paused: bool) {
        config(&e).admin.require_auth();
        e.storage().instance().set(&symbol_short!("paused"), &is_paused);
        extend_instance(&e);
        e.events().publish((symbol_short!("admin"), symbol_short!("paused")), is_paused);
    }

    pub fn maintain(e: Env, id: BytesN<32>) {
        let s = load(&e, &id);
        refresh(&e, &id);
        extend_unclaimed_ttls(&e, &id, &s.offer.buyer, &s.offer.seller);
    }

    pub fn fund(e: Env, id: BytesN<32>, offer: Offer) {
        check(&e, !paused(&e), Error::Conflict);
        let c = config(&e);
        let vault = e.current_contract_address();
        c.coordinator.require_auth();
        let now = e.ledger().timestamp();
        check(&e, !e.storage().persistent().has(&id), Error::Conflict);
        check(&e, now < offer.fund_until, Error::Time);
        check(&e, offer.amount > 0 && offer.buyer != offer.seller
            && offer.buyer != c.coordinator && offer.seller != c.coordinator
            && offer.buyer != c.admin && offer.seller != c.admin
            && offer.buyer != c.token && offer.seller != c.token
            && offer.buyer != vault && offer.seller != vault, Error::Invalid);
        for window in [offer.inspection, offer.ship_window, offer.return_window] {
            check(&e, (1..=2_592_000).contains(&window), Error::Invalid);
        }
        let deadline = now.checked_add(offer.ship_window)
            .unwrap_or_else(|| panic_with_error!(&e, Error::Time));
        offer.buyer.require_auth();
        token::Client::new(&e, &c.token).transfer(&offer.buyer, &vault, &offer.amount);
        let ev = FundedEvent {
            token: c.token,
            buyer: offer.buyer.clone(),
            seller: offer.seller.clone(),
            amount: offer.amount,
            terms: offer.terms.clone(),
            fund_until: offer.fund_until,
        };
        save(&e, &id, &mut Escrow { offer, phase: Phase::Funded, revision: 0, deadline,
            since: now, cancel_at: 0, resolver: None, case_hash: None, decision: None, buyer_share: 0 });
        e.events().publish((symbol_short!("funded"), id), ev);
    }

    /// Withdraws an unclaimed payout once the recipient restores their trustline/authorization.
    pub fn claim(e: Env, id: BytesN<32>, party: Address) {
        party.require_auth();
        let key = ClaimKey::Unclaimed(id.clone(), party.clone());
        let amount: i128 = e.storage().persistent().get(&key)
            .unwrap_or_else(|| panic_with_error!(&e, Error::Missing));
        check(&e, amount > 0, Error::Missing);
        e.storage().persistent().remove(&key);
        extend_instance(&e);
        if e.storage().persistent().has(&id) {
            let s = load(&e, &id);
            refresh(&e, &id);
            extend_unclaimed_ttls(&e, &id, &s.offer.buyer, &s.offer.seller);
        }
        token::Client::new(&e, &config(&e).token).transfer(&e.current_contract_address(), &party, &amount);
        e.events().publish((symbol_short!("claimed"), id, party), amount);
    }

    pub fn request_cancel(e: Env, id: BytesN<32>) {
        let mut s = load(&e, &id);
        s.offer.buyer.require_auth();
        check(&e, s.phase == Phase::Funded, Error::Conflict);
        s.cancel_at = e.ledger().timestamp();
        s.phase = Phase::CancelPending;
        save(&e, &id, &mut s);
    }

    /// Coordinator attests that the carrier verified absence of handover.
    pub fn cancel(e: Env, id: BytesN<32>, at: u64) {
        config(&e).coordinator.require_auth();
        let mut s = load(&e, &id);
        check(&e, s.phase == Phase::CancelPending, Error::Conflict);
        check(&e, at >= s.cancel_at && at <= e.ledger().timestamp(), Error::Time);
        let total = s.offer.amount;
        pay(&e, &id, &mut s, total);
    }

    pub fn shipped(e: Env, id: BytesN<32>, at: u64) {
        config(&e).coordinator.require_auth();
        let mut s = load(&e, &id);
        check(&e, matches!(s.phase, Phase::Funded | Phase::CancelPending), Error::Conflict);
        check(&e, s.since <= at && at <= e.ledger().timestamp() && at <= s.deadline, Error::Time);
        s.since = at;
        s.phase = Phase::Shipped;
        s.deadline = 0;
        save(&e, &id, &mut s);
    }

    /// Records verified delivery and opens the inspection window `[at, at + inspection)`.
    /// Rejects late reports where `now >= at + inspection` (`Error::Time`) so the inspecting
    /// party can never be deprived of their inspection window; late carrier reports must be
    /// escalated via `incident()` for resolver arbitration.
    pub fn delivered(e: Env, id: BytesN<32>, at: u64) {
        config(&e).coordinator.require_auth();
        let mut s = load(&e, &id);
        check(&e, matches!(s.phase, Phase::Shipped | Phase::ReturnRequired), Error::Conflict);
        let now = e.ledger().timestamp();
        let deadline = at.checked_add(s.offer.inspection)
            .unwrap_or_else(|| panic_with_error!(&e, Error::Time));
        check(&e, s.since <= at && at <= now && now < deadline, Error::Time);
        if s.phase == Phase::ReturnRequired { check(&e, at <= s.deadline, Error::Time); }
        s.phase = if s.phase == Phase::Shipped { Phase::Inspecting } else { Phase::ReturnInspect };
        s.since = at;
        s.deadline = deadline;
        save(&e, &id, &mut s);
    }

    pub fn release(e: Env, id: BytesN<32>, early: bool) {
        let mut s = load(&e, &id);
        check(&e, matches!(s.phase, Phase::Inspecting | Phase::ReturnInspect), Error::Conflict);
        if early {
            if s.phase == Phase::Inspecting { s.offer.buyer.require_auth(); }
            else { s.offer.seller.require_auth(); }
        } else { check(&e, e.ledger().timestamp() >= s.deadline, Error::Time); }
        let refund = if s.phase == Phase::ReturnInspect { s.buyer_share } else { 0 };
        pay(&e, &id, &mut s, refund);
    }

    pub fn dispute(e: Env, id: BytesN<32>, who: Address, reason: BytesN<32>) {
        who.require_auth();
        let mut s = load(&e, &id);
        check(&e, who == s.offer.buyer || who == s.offer.seller, Error::Forbidden);
        let now = e.ledger().timestamp();
        s.phase = match s.phase {
            Phase::Inspecting | Phase::ReturnInspect => {
                check(&e, now < s.deadline, Error::Time);
                if s.phase == Phase::ReturnInspect {
                    check(&e, who == s.offer.seller, Error::Forbidden);
                    Phase::ReturnDisputed
                } else { Phase::Disputed }
            },
            Phase::Funded | Phase::CancelPending | Phase::Shipped => Phase::Disputed,
            Phase::ReturnRequired => {
                check(&e, now >= s.deadline, Error::Time);
                Phase::ReturnDisputed
            },
            _ => panic_with_error!(&e, Error::Conflict),
        };
        s.case_hash = Some(reason);
        s.deadline = 0;
        save(&e, &id, &mut s);
    }

    /// A verified carrier incident opens a case for the assigned resolver.
    pub fn incident(e: Env, id: BytesN<32>, revision: u32, reason: BytesN<32>) {
        config(&e).coordinator.require_auth();
        let mut s = load(&e, &id);
        check(&e, s.revision == revision, Error::Conflict);
        if matches!(s.phase, Phase::Inspecting | Phase::ReturnInspect) {
            check(&e, e.ledger().timestamp() < s.deadline, Error::Time);
        }
        s.phase = match s.phase {
            Phase::Funded | Phase::CancelPending | Phase::Shipped | Phase::Inspecting => Phase::Disputed,
            Phase::ReturnRequired | Phase::ReturnInspect => Phase::ReturnDisputed,
            _ => panic_with_error!(&e, Error::Conflict),
        };
        s.case_hash = Some(reason);
        s.deadline = 0;
        save(&e, &id, &mut s);
    }

    pub fn assign(e: Env, id: BytesN<32>, revision: u32, resolver: Address) {
        let c = config(&e);
        c.admin.require_auth();
        let mut s = load(&e, &id);
        check(&e, revision == s.revision, Error::Conflict);
        check(&e, matches!(s.phase, Phase::Disputed | Phase::ReturnDisputed), Error::Conflict);
        check(&e, resolver != c.admin && resolver != c.coordinator
            && resolver != c.token && resolver != e.current_contract_address()
            && resolver != s.offer.buyer && resolver != s.offer.seller, Error::Forbidden);
        s.resolver = Some(resolver);
        save(&e, &id, &mut s);
    }

    pub fn decide(e: Env, id: BytesN<32>, revision: u32, decision: BytesN<32>, buyer_share: i128, needs_return: bool) {
        let mut s = load(&e, &id);
        check(&e, matches!(s.phase, Phase::Disputed | Phase::ReturnDisputed)
            && s.revision == revision, Error::Conflict);
        s.resolver.clone().unwrap_or_else(|| panic_with_error!(&e, Error::Forbidden)).require_auth();
        check(&e, (0..=s.offer.amount).contains(&buyer_share), Error::Invalid);
        s.decision = Some(decision);
        if needs_return {
            check(&e, s.phase == Phase::Disputed && buyer_share > 0, Error::Invalid);
            let since = e.ledger().timestamp();
            let deadline = since.checked_add(s.offer.return_window)
                .unwrap_or_else(|| panic_with_error!(&e, Error::Time));
            s.phase = Phase::ReturnRequired;
            s.since = since;
            s.deadline = deadline;
            s.buyer_share = buyer_share;
            save(&e, &id, &mut s);
        } else { pay(&e, &id, &mut s, buyer_share); }
    }
}

#[cfg(test)]
mod test;
