use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};

struct Fixture {
    e: Env, contract: Address, asset: Address, buyer: Address, seller: Address,
    resolver: Address, admin: Address, id: BytesN<32>, offer: Offer,
}
impl Fixture {
    fn new() -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().with_mut(|l| l.timestamp = 1000);
        let issuer = Address::generate(&e);
        let asset = e.register_stellar_asset_contract_v2(issuer).address();
        let buyer = Address::generate(&e);
        let seller = Address::generate(&e);
        let admin = Address::generate(&e);
        let resolver = Address::generate(&e);
        let coordinator = Address::generate(&e);
        let contract = e.register(VPayEscrowContract, (asset.clone(), coordinator, admin.clone()));
        token::StellarAssetClient::new(&e, &asset).mint(&buyer, &1000);
        let offer = Offer { buyer: buyer.clone(), seller: seller.clone(), amount: 100,
            terms: BytesN::from_array(&e, &[2;32]), inspection: 259200, ship_window: 600,
            return_window: 7200, fund_until: 1300 };
        let id = BytesN::from_array(&e, &[1;32]);
        Self {e,contract,asset,buyer,seller,resolver,admin,id,offer}
    }
    fn c(&self) -> VPayEscrowContractClient<'_> { VPayEscrowContractClient::new(&self.e,&self.contract) }
    fn balance(&self, a: &Address) -> i128 { token::Client::new(&self.e,&self.asset).balance(a) }
    fn at(&self,t: u64) { self.e.ledger().with_mut(|l| l.timestamp=t); }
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

