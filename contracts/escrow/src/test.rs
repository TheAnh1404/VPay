use super::*;
use soroban_sdk::testutils::storage::Persistent as _;
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{IntoVal, Val, Vec};

struct Fixture {
    e: Env, contract: Address, asset: Address, buyer: Address, seller: Address,
    resolver: Address, admin: Address, coordinator: Address, id: BytesN<32>, offer: Offer,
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
        sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
        let asset = sac.address();
        let buyer = Address::generate(&e);
        let seller = Address::generate(&e);
        let admin = Address::generate(&e);
        let resolver = Address::generate(&e);
        let coordinator = Address::generate(&e);
        let contract = e.register(VPayEscrowContract, (asset.clone(), coordinator.clone(), admin.clone()));
        token::StellarAssetClient::new(&e, &asset).mint(&buyer, &1000);
        let offer = Offer { buyer: buyer.clone(), seller: seller.clone(), amount: 100,
            terms: BytesN::from_array(&e, &[2;32]), inspection: 259200, ship_window: 600,
            return_window: 7200, fund_until: 1300 };
        let id = BytesN::from_array(&e, &[1;32]);
        Self {e,contract,asset,buyer,seller,resolver,admin,coordinator,id,offer}
    }
    fn c(&self) -> VPayEscrowContractClient<'_> { VPayEscrowContractClient::new(&self.e,&self.contract) }
    fn balance(&self, a: &Address) -> i128 { token::Client::new(&self.e,&self.asset).balance(a) }
    fn at(&self,t: u64) { self.e.ledger().with_mut(|l| l.timestamp=t); }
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
    fn fund(&self) { self.c().fund(&self.id,&self.offer); }
    fn delivered(&self) {
        self.fund();
        self.c().shipped(&self.id,&1000);
        self.at(1100);
        self.c().delivered(&self.id,&1100);
    }
    fn dispute(&self) {
        self.c().dispute(&self.id,&self.buyer,&self.offer.terms);
        self.c().assign(&self.id,&self.c().get(&self.id).revision,&self.resolver);
    }
    fn decide(&self, refund: i128, returns: bool) {
        let rev=self.c().get(&self.id).revision;
        self.c().decide(&self.id,&rev,&self.offer.terms,&refund,&returns);
    }
}

#[test]
fn funding_requires_auth_and_is_atomic() {
    let f=Fixture::new();
    f.e.set_auths(&[]);
    assert!(f.c().try_fund(&f.id,&f.offer).is_err());
    assert_eq!(f.balance(&f.contract),0);
    f.e.mock_all_auths();
    f.fund();
    assert!(f.c().try_fund(&f.id,&f.offer).is_err());
    assert_eq!(f.balance(&f.buyer),900);
    assert_eq!(f.balance(&f.contract),100);
}

#[test]
fn expiry_boundary_and_single_payout() {
    let f=Fixture::new();
    f.delivered();
    assert_eq!(f.c().get(&f.id).deadline,260300);
    f.at(260299);
    assert!(f.c().try_release(&f.id,&false).is_err());
    f.at(260300);
    assert!(f.c().try_dispute(&f.id,&f.buyer,&f.offer.terms).is_err());
    f.c().release(&f.id,&false);
    assert!(f.c().try_release(&f.id,&false).is_err());
    assert_eq!(f.balance(&f.seller),100);
}

#[test]
fn dispute_before_cutoff_blocks_release_and_pins_allocation() {
    let f=Fixture::new();
    f.delivered();
    f.at(260299);
    f.dispute();
    f.at(260310);
    assert!(f.c().try_release(&f.id,&false).is_err());
    assert!(f.c().try_release(&f.id,&true).is_err());
    assert!(f.c().try_assign(&f.id,&f.c().get(&f.id).revision,&f.admin).is_err());
    assert!(f.c().try_assign(&f.id,&f.c().get(&f.id).revision,&f.buyer).is_err());
    let rev=f.c().get(&f.id).revision;
    assert!(f.c().try_decide(&f.id,&rev,&f.offer.terms,&101,&false).is_err());
    assert!(f.c().try_decide(&f.id,&(rev-1),&f.offer.terms,&10,&false).is_err());
    f.decide(43,false);
    assert_eq!(f.balance(&f.buyer),943);
    assert_eq!(f.balance(&f.seller),57);
    assert_eq!(f.balance(&f.contract),0);
}

#[test]
fn return_dispute_requires_another_decision() {
    let f=Fixture::new(); f.delivered(); f.dispute(); f.decide(100,true);
    assert_eq!(f.balance(&f.contract),100);
    assert!(f.c().try_release(&f.id,&true).is_err());
    f.at(1500); f.c().delivered(&f.id,&1490);
    assert!(f.c().try_dispute(&f.id,&f.buyer,&f.offer.terms).is_err());
    f.c().dispute(&f.id,&f.seller,&f.offer.terms);
    f.at(300000);
    assert!(f.c().try_release(&f.id,&false).is_err());
    f.decide(25,false);
    assert_eq!(f.balance(&f.buyer),925);
    assert_eq!(f.balance(&f.seller),75);
}

#[test]
fn early_and_return_acceptance() {
    let f=Fixture::new(); f.delivered(); f.c().release(&f.id,&true);
    assert_eq!(f.balance(&f.seller),100);
    let f=Fixture::new(); f.delivered(); f.dispute(); f.decide(80,true);
    f.c().delivered(&f.id,&1100); f.c().release(&f.id,&true);
    assert_eq!(f.balance(&f.buyer),980); assert_eq!(f.balance(&f.seller),20);
}

#[test]
fn cancellation_requires_no_handover() {
    let f=Fixture::new(); f.fund();
    assert!(f.c().try_cancel(&f.id,&1000).is_err());
    f.c().request_cancel(&f.id); f.c().shipped(&f.id,&1000);
    assert!(f.c().try_cancel(&f.id,&1000).is_err());
    let f=Fixture::new(); f.fund(); f.c().request_cancel(&f.id); f.c().cancel(&f.id,&1000);
    assert_eq!(f.balance(&f.buyer),1000);
    assert_eq!(f.balance(&f.contract),0);
}

#[test]
fn expired_offer_leaves_balances_and_storage_untouched() {
    let f = Fixture::new();
    f.at(f.offer.fund_until);
    assert!(f.c().try_fund(&f.id, &f.offer).is_err());
    assert!(!f.c().exists(&f.id));
    assert_eq!(f.balance(&f.buyer), 1000);
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn coordinator_attestation_must_follow_cancellation_request() {
    let f = Fixture::new();
    f.fund();
    f.at(1200);
    f.c().request_cancel(&f.id);
    assert!(f.c().try_cancel(&f.id, &1199).is_err());
    assert_eq!(f.balance(&f.contract), 100);
    f.c().cancel(&f.id, &1200);
    assert_eq!(f.balance(&f.buyer), 1000);
}

#[test]
fn resolver_and_inspector_signatures_are_distinct() {
    let f = Fixture::new();
    f.delivered();
    f.dispute();
    f.decide(75, true);
    let auths = f.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, f.resolver);
    f.c().delivered(&f.id, &1100);
    f.c().release(&f.id, &true);
    let auths = f.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, f.seller);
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
fn deployment_rejects_token_with_different_decimals() {
    let e = Env::default();
    let token = e.register(SixDecimalToken, ());
    let coordinator = Address::generate(&e);
    let admin = Address::generate(&e);
    e.register(VPayEscrowContract, (token, coordinator, admin));
}

#[test]
fn version_and_admin_controls() {
    let f = Fixture::new();
    assert_eq!(f.c().version(), 2);
    assert!(!f.c().is_paused());
    assert!(f.c().try_set_coordinator(&f.admin).is_err());
    assert!(f.c().try_set_coordinator(&f.asset).is_err());
    assert!(f.c().try_set_coordinator(&f.contract).is_err());

    let next_coord = Address::generate(&f.e);
    f.c().set_coordinator(&next_coord);
    assert_eq!(f.c().settings().coordinator, next_coord);

    f.c().set_paused(&true);
    assert!(f.c().is_paused());
    assert!(f.c().try_fund(&f.id, &f.offer).is_err());
    f.c().set_paused(&false);
    f.fund();

    // Pausing new deposits must not freeze settlement of active escrows.
    f.c().set_paused(&true);
    f.c().shipped(&f.id, &1000);
    f.at(1100);
    f.c().delivered(&f.id, &1100);
    f.c().release(&f.id, &true);
    assert_eq!(f.balance(&f.seller), 100);
}

#[test]
fn maintain_requires_existing_escrow() {
    let f = Fixture::new();
    assert!(f.c().try_maintain(&f.id).is_err());
    f.fund();
    f.c().maintain(&f.id);
}

#[test]
fn shipped_rejects_expired_ship_window() {
    let f = Fixture::new();
    f.fund();
    f.at(1601);
    assert!(f.c().try_shipped(&f.id, &1601).is_err());
}

#[test]
fn seven_decimal_usdc_scale_and_split() {
    let mut f = Fixture::new();
    let total: i128 = 12_345_678_901;
    let buyer_award: i128 = 4_115_226_300;
    let seller_award: i128 = total - buyer_award;
    token::StellarAssetClient::new(&f.e, &f.asset).mint(&f.buyer, &total);
    f.offer.amount = total;
    f.delivered();
    f.dispute();
    f.decide(buyer_award, false);
    assert_eq!(f.balance(&f.buyer), 1000 + buyer_award);
    assert_eq!(f.balance(&f.seller), seller_award);
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn incident_and_return_required_expiry() {
    let f = Fixture::new();
    f.delivered();
    let rev = f.c().get(&f.id).revision;
    assert!(f.c().try_incident(&f.id, &(rev - 1), &f.offer.terms).is_err());
    f.c().incident(&f.id, &rev, &f.offer.terms);
    f.c().assign(&f.id, &f.c().get(&f.id).revision, &f.resolver);
    f.decide(90, true);
    f.at(8299);
    assert!(f.c().try_dispute(&f.id, &f.buyer, &f.offer.terms).is_err());
    f.at(8300);
    f.c().dispute(&f.id, &f.buyer, &f.offer.terms);
    f.decide(100, false);
    assert_eq!(f.balance(&f.buyer), 1000);
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn frozen_recipient_falls_back_to_claim() {
    let f = Fixture::new();
    f.delivered();
    f.dispute();
    let sac_admin = token::StellarAssetClient::new(&f.e, &f.asset);
    sac_admin.set_authorized(&f.seller, &false);
    f.decide(40, false);

    assert_eq!(f.balance(&f.buyer), 940);
    assert_eq!(f.balance(&f.seller), 0);
    assert_eq!(f.balance(&f.contract), 60);
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), 60);
    assert_eq!(f.c().unclaimed(&f.id, &f.buyer), 0);
    assert!(f.c().try_claim(&f.id, &f.seller).is_err());

    sac_admin.set_authorized(&f.seller, &true);
    f.c().maintain(&f.id);
    f.c().claim(&f.id, &f.seller);
    assert_eq!(f.balance(&f.seller), 60);
    assert_eq!(f.balance(&f.contract), 0);
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), 0);
    assert!(f.c().try_claim(&f.id, &f.seller).is_err());
}

#[test]
fn unauthorized_admin_controls_are_rejected() {
    let f = Fixture::new();
    let outsider = Address::generate(&f.e);
    let next_coord = Address::generate(&f.e);

    // Non-admin cannot rotate coordinator.
    f.mock_auth(&f.coordinator, "set_coordinator", (next_coord.clone(),).into_val(&f.e));
    assert!(f.c().try_set_coordinator(&next_coord).is_err());
    f.mock_auth(&outsider, "set_coordinator", (next_coord.clone(),).into_val(&f.e));
    assert!(f.c().try_set_coordinator(&next_coord).is_err());
    assert_eq!(f.c().settings().coordinator, f.coordinator);

    // Admin can rotate coordinator.
    f.mock_auth(&f.admin, "set_coordinator", (next_coord.clone(),).into_val(&f.e));
    f.c().set_coordinator(&next_coord);
    assert_eq!(f.c().settings().coordinator, next_coord);

    // Non-admin cannot toggle pause.
    f.mock_auth(&next_coord, "set_paused", (true,).into_val(&f.e));
    assert!(f.c().try_set_paused(&true).is_err());
    f.mock_auth(&f.buyer, "set_paused", (true,).into_val(&f.e));
    assert!(f.c().try_set_paused(&true).is_err());
    assert!(!f.c().is_paused());

    // Admin can toggle pause and unpause.
    f.mock_auth(&f.admin, "set_paused", (true,).into_val(&f.e));
    f.c().set_paused(&true);
    assert!(f.c().is_paused());
    f.mock_auth(&f.admin, "set_paused", (false,).into_val(&f.e));
    f.c().set_paused(&false);
    assert!(!f.c().is_paused());

    // Non-admin cannot assign resolver in Disputed.
    f.e.mock_all_auths();
    f.delivered();
    f.c().dispute(&f.id, &f.buyer, &f.offer.terms);
    let rev = f.c().get(&f.id).revision;
    f.mock_auth(&next_coord, "assign", (f.id.clone(), rev, f.resolver.clone()).into_val(&f.e));
    assert!(f.c().try_assign(&f.id, &rev, &f.resolver).is_err());
    f.mock_auth(&f.buyer, "assign", (f.id.clone(), rev, f.resolver.clone()).into_val(&f.e));
    assert!(f.c().try_assign(&f.id, &rev, &f.resolver).is_err());
    assert_eq!(f.c().get(&f.id).resolver, None);

    // Admin can assign resolver.
    f.mock_auth(&f.admin, "assign", (f.id.clone(), rev, f.resolver.clone()).into_val(&f.e));
    f.c().assign(&f.id, &rev, &f.resolver);
    assert_eq!(f.c().get(&f.id).resolver, Some(f.resolver.clone()));
}

#[test]
fn unauthorized_coordinator_actions_are_rejected() {
    // Non-coordinator cannot call shipped, delivered, or incident.
    let f = Fixture::new();
    f.fund();

    f.mock_auth(&f.admin, "shipped", (f.id.clone(), 1000u64).into_val(&f.e));
    assert!(f.c().try_shipped(&f.id, &1000).is_err());
    f.mock_auth(&f.seller, "shipped", (f.id.clone(), 1000u64).into_val(&f.e));
    assert!(f.c().try_shipped(&f.id, &1000).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Funded);

    f.mock_auth(&f.coordinator, "shipped", (f.id.clone(), 1000u64).into_val(&f.e));
    f.c().shipped(&f.id, &1000);
    assert_eq!(f.c().get(&f.id).phase, Phase::Shipped);

    f.at(1100);
    f.mock_auth(&f.admin, "delivered", (f.id.clone(), 1100u64).into_val(&f.e));
    assert!(f.c().try_delivered(&f.id, &1100).is_err());
    f.mock_auth(&f.buyer, "delivered", (f.id.clone(), 1100u64).into_val(&f.e));
    assert!(f.c().try_delivered(&f.id, &1100).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Shipped);

    f.mock_auth(&f.coordinator, "delivered", (f.id.clone(), 1100u64).into_val(&f.e));
    f.c().delivered(&f.id, &1100);
    assert_eq!(f.c().get(&f.id).phase, Phase::Inspecting);

    let rev = f.c().get(&f.id).revision;
    f.mock_auth(&f.admin, "incident", (f.id.clone(), rev, f.offer.terms.clone()).into_val(&f.e));
    assert!(f.c().try_incident(&f.id, &rev, &f.offer.terms).is_err());
    f.mock_auth(&f.buyer, "incident", (f.id.clone(), rev, f.offer.terms.clone()).into_val(&f.e));
    assert!(f.c().try_incident(&f.id, &rev, &f.offer.terms).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Inspecting);

    f.mock_auth(&f.coordinator, "incident", (f.id.clone(), rev, f.offer.terms.clone()).into_val(&f.e));
    f.c().incident(&f.id, &rev, &f.offer.terms);
    assert_eq!(f.c().get(&f.id).phase, Phase::Disputed);

    // Non-coordinator cannot finalize cancel.
    let f = Fixture::new();
    f.fund();
    f.c().request_cancel(&f.id);
    f.mock_auth(&f.buyer, "cancel", (f.id.clone(), 1000u64).into_val(&f.e));
    assert!(f.c().try_cancel(&f.id, &1000).is_err());
    f.mock_auth(&f.admin, "cancel", (f.id.clone(), 1000u64).into_val(&f.e));
    assert!(f.c().try_cancel(&f.id, &1000).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::CancelPending);

    f.mock_auth(&f.coordinator, "cancel", (f.id.clone(), 1000u64).into_val(&f.e));
    f.c().cancel(&f.id, &1000);
    assert_eq!(f.c().get(&f.id).phase, Phase::Refunded);
    assert_eq!(f.balance(&f.buyer), 1000);
}

#[test]
fn unauthorized_party_and_resolver_actions_are_rejected() {
    // request_cancel: only buyer may request.
    let f = Fixture::new();
    f.fund();
    f.mock_auth(&f.seller, "request_cancel", (f.id.clone(),).into_val(&f.e));
    assert!(f.c().try_request_cancel(&f.id).is_err());
    f.mock_auth(&f.coordinator, "request_cancel", (f.id.clone(),).into_val(&f.e));
    assert!(f.c().try_request_cancel(&f.id).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Funded);
    f.mock_auth(&f.buyer, "request_cancel", (f.id.clone(),).into_val(&f.e));
    f.c().request_cancel(&f.id);
    assert_eq!(f.c().get(&f.id).phase, Phase::CancelPending);

    // release(true) in Inspecting: only buyer may accept early.
    let f = Fixture::new();
    f.delivered();
    f.mock_auth(&f.seller, "release", (f.id.clone(), true).into_val(&f.e));
    assert!(f.c().try_release(&f.id, &true).is_err());
    f.mock_auth(&f.admin, "release", (f.id.clone(), true).into_val(&f.e));
    assert!(f.c().try_release(&f.id, &true).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Inspecting);
    f.mock_auth(&f.buyer, "release", (f.id.clone(), true).into_val(&f.e));
    f.c().release(&f.id, &true);
    assert_eq!(f.c().get(&f.id).phase, Phase::Released);

    // dispute + decide + ReturnInspect release(true) + claim auth checks.
    let f = Fixture::new();
    let outsider = Address::generate(&f.e);
    f.delivered();

    // Outsider cannot open a dispute even with their own auth.
    f.mock_auth(&outsider, "dispute", (f.id.clone(), outsider.clone(), f.offer.terms.clone()).into_val(&f.e));
    assert!(f.c().try_dispute(&f.id, &outsider, &f.offer.terms).is_err());
    // Buyer cannot spoof seller as `who`.
    f.mock_auth(&f.buyer, "dispute", (f.id.clone(), f.seller.clone(), f.offer.terms.clone()).into_val(&f.e));
    assert!(f.c().try_dispute(&f.id, &f.seller, &f.offer.terms).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Inspecting);

    // Buyer opens dispute with own auth.
    f.mock_auth(&f.buyer, "dispute", (f.id.clone(), f.buyer.clone(), f.offer.terms.clone()).into_val(&f.e));
    f.c().dispute(&f.id, &f.buyer, &f.offer.terms);
    f.e.mock_all_auths();
    f.c().assign(&f.id, &f.c().get(&f.id).revision, &f.resolver);

    // Non-resolver cannot decide.
    let rev = f.c().get(&f.id).revision;
    f.mock_auth(&f.admin, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 60i128, true).into_val(&f.e));
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &60, &true).is_err());
    f.mock_auth(&f.buyer, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 60i128, true).into_val(&f.e));
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &60, &true).is_err());
    f.mock_auth(&outsider, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 60i128, true).into_val(&f.e));
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &60, &true).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Disputed);

    // Assigned resolver decides return required.
    f.mock_auth(&f.resolver, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 60i128, true).into_val(&f.e));
    f.c().decide(&f.id, &rev, &f.offer.terms, &60, &true);
    assert_eq!(f.c().get(&f.id).phase, Phase::ReturnRequired);

    // Deliver return; freeze seller to also test claim auth after early release.
    f.e.mock_all_auths();
    f.c().delivered(&f.id, &1100);
    assert_eq!(f.c().get(&f.id).phase, Phase::ReturnInspect);

    // In ReturnInspect, buyer cannot accept early or dispute.
    f.mock_auth(&f.buyer, "release", (f.id.clone(), true).into_val(&f.e));
    assert!(f.c().try_release(&f.id, &true).is_err());
    f.mock_auth(&f.buyer, "dispute", (f.id.clone(), f.buyer.clone(), f.offer.terms.clone()).into_val(&f.e));
    assert!(f.c().try_dispute(&f.id, &f.buyer, &f.offer.terms).is_err());

    // Freeze seller SAC authorization so seller's 40 becomes unclaimed upon seller early release.
    f.e.mock_all_auths();
    let sac_admin = token::StellarAssetClient::new(&f.e, &f.asset);
    sac_admin.set_authorized(&f.seller, &false);

    f.mock_auth(&f.seller, "release", (f.id.clone(), true).into_val(&f.e));
    f.c().release(&f.id, &true);
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), 40);

    // Restore seller authorization, then verify wrong party cannot claim seller's unclaimed balance.
    f.e.mock_all_auths();
    sac_admin.set_authorized(&f.seller, &true);
    f.mock_auth(&f.buyer, "claim", (f.id.clone(), f.seller.clone()).into_val(&f.e));
    assert!(f.c().try_claim(&f.id, &f.seller).is_err());
    f.mock_auth(&f.admin, "claim", (f.id.clone(), f.seller.clone()).into_val(&f.e));
    assert!(f.c().try_claim(&f.id, &f.seller).is_err());
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), 40);

    // Seller can claim with own auth.
    f.mock_auth(&f.seller, "claim", (f.id.clone(), f.seller.clone()).into_val(&f.e));
    f.c().claim(&f.id, &f.seller);
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), 0);
    assert_eq!(f.balance(&f.seller), 40);
    assert_eq!(f.balance(&f.buyer), 960);
}

#[test]
fn fund_rejects_invalid_parties_amounts_and_windows() {
    let f = Fixture::new();

    // Invalid party addresses: token, contract vault, self, coordinator, admin.
    for (bad_buyer, bad_seller) in [
        (f.asset.clone(), f.seller.clone()),
        (f.buyer.clone(), f.asset.clone()),
        (f.contract.clone(), f.seller.clone()),
        (f.buyer.clone(), f.contract.clone()),
        (f.buyer.clone(), f.buyer.clone()),
        (f.coordinator.clone(), f.seller.clone()),
        (f.buyer.clone(), f.coordinator.clone()),
        (f.admin.clone(), f.seller.clone()),
        (f.buyer.clone(), f.admin.clone()),
    ] {
        let mut offer = f.offer.clone();
        offer.buyer = bad_buyer;
        offer.seller = bad_seller;
        assert!(f.c().try_fund(&f.id, &offer).is_err());
    }

    // Non-positive amounts.
    for bad_amount in [0i128, -1i128] {
        let mut offer = f.offer.clone();
        offer.amount = bad_amount;
        assert!(f.c().try_fund(&f.id, &offer).is_err());
    }

    // Out-of-bounds windows (0 and > 2_592_000).
    for bad_window in [0u64, 2_592_001u64] {
        let mut o1 = f.offer.clone();
        o1.inspection = bad_window;
        assert!(f.c().try_fund(&f.id, &o1).is_err());

        let mut o2 = f.offer.clone();
        o2.ship_window = bad_window;
        assert!(f.c().try_fund(&f.id, &o2).is_err());

        let mut o3 = f.offer.clone();
        o3.return_window = bad_window;
        assert!(f.c().try_fund(&f.id, &o3).is_err());
    }

    assert!(!f.c().exists(&f.id));
    assert_eq!(f.balance(&f.buyer), 1000);
    assert_eq!(f.balance(&f.contract), 0);

    // Inclusive boundary values (1 and 2_592_000) succeed.
    let mut min_offer = f.offer.clone();
    min_offer.inspection = 1;
    min_offer.ship_window = 1;
    min_offer.return_window = 2_592_000;
    f.c().fund(&f.id, &min_offer);
    assert_eq!(f.c().get(&f.id).phase, Phase::Funded);
}

#[test]
fn decide_edge_cases() {
    let f = Fixture::new();
    f.delivered();
    f.c().dispute(&f.id, &f.buyer, &f.offer.terms);

    // Cannot decide before a resolver is assigned.
    let rev = f.c().get(&f.id).revision;
    assert_eq!(f.c().get(&f.id).resolver, None);
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &50, &false).is_err());

    // Assign resolver, then test invalid decide arguments.
    f.c().assign(&f.id, &rev, &f.resolver);
    let rev = f.c().get(&f.id).revision;
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &0, &true).is_err());
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &(-1i128), &false).is_err());

    // Valid return-required decision.
    f.c().decide(&f.id, &rev, &f.offer.terms, &80, &true);
    assert_eq!(f.c().get(&f.id).phase, Phase::ReturnRequired);

    // Deliver return and have seller dispute into ReturnDisputed.
    f.c().delivered(&f.id, &1100);
    f.c().dispute(&f.id, &f.seller, &f.offer.terms);
    assert_eq!(f.c().get(&f.id).phase, Phase::ReturnDisputed);

    // Second return loop (needs_return == true) is forbidden in ReturnDisputed.
    let rev = f.c().get(&f.id).revision;
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &80, &true).is_err());

    // Direct settlement (needs_return == false) succeeds.
    f.c().decide(&f.id, &rev, &f.offer.terms, &30, &false);
    assert_eq!(f.c().get(&f.id).phase, Phase::Split);
    assert_eq!(f.balance(&f.buyer), 930);
    assert_eq!(f.balance(&f.seller), 70);
}

#[test]
fn return_inspect_timeout_allows_permissionless_release() {
    let f = Fixture::new();
    f.delivered();
    f.dispute();
    f.decide(70, true);
    f.at(1200);
    f.c().delivered(&f.id, &1200);
    assert_eq!(f.c().get(&f.id).phase, Phase::ReturnInspect);
    assert_eq!(f.c().get(&f.id).deadline, 260400);

    // Permissionless release fails one second before deadline.
    f.at(260399);
    f.e.set_auths(&[]);
    assert!(f.c().try_release(&f.id, &false).is_err());

    // At deadline, anyone can settle with zero auths and buyer receives awarded buyer_share.
    f.at(260400);
    f.c().release(&f.id, &false);
    assert_eq!(f.c().get(&f.id).phase, Phase::Split);
    assert_eq!(f.balance(&f.buyer), 970);
    assert_eq!(f.balance(&f.seller), 30);
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn assign_reassignment_in_disputed_and_return_disputed() {
    let f = Fixture::new();
    let resolver2 = Address::generate(&f.e);
    let resolver3 = Address::generate(&f.e);
    f.delivered();
    f.dispute();

    // Invalid resolver targets (token, vault, coordinator, seller) are rejected.
    let rev = f.c().get(&f.id).revision;
    for bad in [&f.asset, &f.contract, &f.coordinator, &f.seller] {
        assert!(f.c().try_assign(&f.id, &rev, bad).is_err());
    }

    // Reassign resolver in Disputed from f.resolver -> resolver2.
    f.c().assign(&f.id, &rev, &resolver2);
    assert_eq!(f.c().get(&f.id).resolver, Some(resolver2.clone()));

    // Old resolver can no longer decide.
    let rev = f.c().get(&f.id).revision;
    f.mock_auth(&f.resolver, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 50i128, true).into_val(&f.e));
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &50, &true).is_err());

    // New resolver2 decides return required.
    f.mock_auth(&resolver2, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 50i128, true).into_val(&f.e));
    f.c().decide(&f.id, &rev, &f.offer.terms, &50, &true);
    assert_eq!(f.c().get(&f.id).phase, Phase::ReturnRequired);

    // Deliver return and open ReturnDisputed.
    f.e.mock_all_auths();
    f.c().delivered(&f.id, &1100);
    f.c().dispute(&f.id, &f.seller, &f.offer.terms);
    assert_eq!(f.c().get(&f.id).phase, Phase::ReturnDisputed);

    // Reassign resolver in ReturnDisputed from resolver2 -> resolver3.
    let rev = f.c().get(&f.id).revision;
    f.c().assign(&f.id, &rev, &resolver3);
    assert_eq!(f.c().get(&f.id).resolver, Some(resolver3.clone()));

    // Old resolver2 can no longer decide in ReturnDisputed.
    let rev = f.c().get(&f.id).revision;
    f.mock_auth(&resolver2, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 20i128, false).into_val(&f.e));
    assert!(f.c().try_decide(&f.id, &rev, &f.offer.terms, &20, &false).is_err());

    // New resolver3 settles ReturnDisputed.
    f.mock_auth(&resolver3, "decide", (f.id.clone(), rev, f.offer.terms.clone(), 20i128, false).into_val(&f.e));
    f.c().decide(&f.id, &rev, &f.offer.terms, &20, &false);
    assert_eq!(f.c().get(&f.id).phase, Phase::Split);
    assert_eq!(f.balance(&f.buyer), 920);
    assert_eq!(f.balance(&f.seller), 80);
}

#[test]
fn late_delivery_report_is_rejected_and_escalates_via_incident() {
    let f = Fixture::new();
    f.fund();
    f.c().shipped(&f.id, &1000);
    // Advance ledger to at + inspection so inspection window would already be expired.
    f.at(1100 + f.offer.inspection);
    assert!(f.c().try_delivered(&f.id, &1100).is_err());
    assert_eq!(f.c().get(&f.id).phase, Phase::Shipped);

    // Coordinator escalates the late carrier report via incident().
    let rev = f.c().get(&f.id).revision;
    f.c().incident(&f.id, &rev, &f.offer.terms);
    assert_eq!(f.c().get(&f.id).phase, Phase::Disputed);
}

#[test]
fn split_with_frozen_buyer_pays_seller_and_preserves_claim() {
    let mut f = Fixture::new();
    let total: i128 = 10_000_000;
    let buyer_award: i128 = 3_000_000;
    let seller_award: i128 = total - buyer_award;
    token::StellarAssetClient::new(&f.e, &f.asset).mint(&f.buyer, &total);
    f.offer.amount = total;
    f.delivered();
    f.dispute();

    let sac_admin = token::StellarAssetClient::new(&f.e, &f.asset);
    sac_admin.set_authorized(&f.buyer, &false);
    f.decide(buyer_award, false);

    assert_eq!(f.balance(&f.seller), seller_award);
    assert_eq!(f.balance(&f.buyer), 1000);
    assert_eq!(f.balance(&f.contract), buyer_award);
    assert_eq!(f.c().unclaimed(&f.id, &f.buyer), buyer_award);
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), 0);

    // Failed claim while still frozen must roll back atomically without losing unclaimed balance.
    assert!(f.c().try_claim(&f.id, &f.buyer).is_err());
    assert_eq!(f.c().unclaimed(&f.id, &f.buyer), buyer_award);

    sac_admin.set_authorized(&f.buyer, &true);
    f.c().claim(&f.id, &f.buyer);
    assert_eq!(f.c().unclaimed(&f.id, &f.buyer), 0);
    assert_eq!(f.balance(&f.buyer), 1000 + buyer_award);
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn split_with_both_parties_frozen_isolates_claims_and_extends_ttls() {
    let mut f = Fixture::with_min_ttl(Some(518_400));
    let total: i128 = 10_000_000;
    let buyer_award: i128 = 2_500_000;
    let seller_award: i128 = total - buyer_award;
    token::StellarAssetClient::new(&f.e, &f.asset).mint(&f.buyer, &total);
    f.offer.amount = total;
    f.delivered();
    f.dispute();

    let sac_admin = token::StellarAssetClient::new(&f.e, &f.asset);
    sac_admin.set_authorized(&f.buyer, &false);
    sac_admin.set_authorized(&f.seller, &false);
    f.decide(buyer_award, false);

    assert_eq!(f.balance(&f.contract), total);
    assert_eq!(f.c().unclaimed(&f.id, &f.buyer), buyer_award);
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), seller_award);

    // Advance ledgers past half of ttl_target (518_400 / 2 = 259_200) while keeping SAC alive,
    // then verify maintain() bumps both unclaimed entries' TTLs.
    f.e.ledger().with_mut(|l| l.sequence_number += 300_000);
    let (buyer_ttl_before, seller_ttl_before) = f.e.as_contract(&f.contract, || {
        (
            f.e.storage().persistent().get_ttl(&ClaimKey::Unclaimed(f.id.clone(), f.buyer.clone())),
            f.e.storage().persistent().get_ttl(&ClaimKey::Unclaimed(f.id.clone(), f.seller.clone())),
        )
    });
    f.c().maintain(&f.id);
    let (buyer_ttl_after, seller_ttl_after) = f.e.as_contract(&f.contract, || {
        (
            f.e.storage().persistent().get_ttl(&ClaimKey::Unclaimed(f.id.clone(), f.buyer.clone())),
            f.e.storage().persistent().get_ttl(&ClaimKey::Unclaimed(f.id.clone(), f.seller.clone())),
        )
    });
    assert!(buyer_ttl_after > buyer_ttl_before);
    assert!(seller_ttl_after > seller_ttl_before);

    // Reauthorize seller only; seller claims their own share while buyer's share remains intact.
    sac_admin.set_authorized(&f.seller, &true);
    f.mock_auth(&f.buyer, "claim", (f.id.clone(), f.seller.clone()).into_val(&f.e));
    assert!(f.c().try_claim(&f.id, &f.seller).is_err());
    f.mock_auth(&f.seller, "claim", (f.id.clone(), f.seller.clone()).into_val(&f.e));
    f.c().claim(&f.id, &f.seller);
    assert_eq!(f.c().unclaimed(&f.id, &f.seller), 0);
    assert_eq!(f.c().unclaimed(&f.id, &f.buyer), buyer_award);
    assert_eq!(f.balance(&f.seller), seller_award);

    // Reauthorize buyer and claim remaining balance.
    f.e.mock_all_auths();
    sac_admin.set_authorized(&f.buyer, &true);
    f.mock_auth(&f.buyer, "claim", (f.id.clone(), f.buyer.clone()).into_val(&f.e));
    f.c().claim(&f.id, &f.buyer);
    assert_eq!(f.c().unclaimed(&f.id, &f.buyer), 0);
    assert_eq!(f.balance(&f.buyer), 1000 + buyer_award);
    assert_eq!(f.balance(&f.contract), 0);
}

#[test]
fn dispute_from_early_phases_and_permissionless_inspect_timeout() {
    for cancel_first in [false, true] {
        let f = Fixture::new();
        f.fund();
        if cancel_first {
            f.c().request_cancel(&f.id);
        }
        f.c().dispute(&f.id, &f.buyer, &f.offer.terms);
        assert_eq!(f.c().get(&f.id).phase, Phase::Disputed);
    }

    // Permissionless release on Inspecting timeout works with zero auths.
    let f = Fixture::new();
    f.delivered();
    let deadline = f.c().get(&f.id).deadline;
    f.at(deadline);
    f.e.set_auths(&[]);
    f.c().release(&f.id, &false);
    assert_eq!(f.c().get(&f.id).phase, Phase::Released);
    assert_eq!(f.balance(&f.seller), 100);
}

