import test, { suite } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign } from "node:crypto";
import sdk from "@stellar/stellar-sdk";
import {
  ApiError,
  DEFAULT_CIRCLE_TESTNET_USDC_ISSUER,
  digest,
  networkPassphrase,
  now,
  secret,
} from "../lib/common.mjs";
import { challenge, login } from "../lib/accounts.mjs";
import { closeDb, one, run } from "../lib/db.mjs";
import {
  accept,
  create,
  createQuote,
  dashboard,
  deal,
  preview,
} from "../lib/deals.mjs";
import {
  computeVndQuoteMath,
  fetchFxSnapshot,
  resetFxFetcher,
  setFxFetcher,
} from "../lib/fx.mjs";
import { handle } from "../lib/http.mjs";
import {
  applyState,
  preflightDeal,
  prepare,
  reconcile,
  submit,
} from "../lib/payments.mjs";
import {
  getContractRegistry,
  resetClassicSubmitter,
  resetHorizonFetcher,
  resetStellarClients,
  setClassicSubmitter,
  setHorizonFetcher,
} from "../lib/stellar.mjs";
import { tick } from "../lib/worker.mjs";

let testDir;
let seller;
let buyer;
let resolver;
let administrator;

async function identity() {
  const keys = generateKeyPairSync("ed25519");
  const raw = Buffer.concat([
    Buffer.from([48]),
    keys.publicKey.export({ type: "spki", format: "der" }).subarray(-32),
  ]);
  let crc = 0;
  for (const b of raw) {
    crc ^= b << 8;
    for (let j = 0; j < 8; j++)
      crc = ((crc << 1) ^ (crc & 32768 ? 4129 : 0)) & 65535;
  }
  const bits = Array.from(
    Buffer.concat([raw, Buffer.from([crc & 255, crc >>> 8])]),
    (b) => b.toString(2).padStart(8, "0"),
  ).join("");
  const address = bits
    .match(/.{5}/g)
    .map((s) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(s, 2)])
    .join("");
  const c = await challenge(address);
  const signature = sign(
    null,
    Buffer.from(digest("Stellar Signed Message:\n" + c.message), "hex"),
    keys.privateKey,
  ).toString("base64");
  const session = await login({ id: c.id, signature });
  return {
    address,
    keys,
    token: session.token,
    authenticated: now(),
    resolver: 0,
    disabled: 0,
  };
}

async function http(path, u, body, headers = {}) {
  return handle(
    new Request("http://localhost:4000/api/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        ...(u ? { cookie: "vpay_session=" + u.token } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    path.split("?")[0].split("/"),
  );
}

function horizonInfo({
  address,
  exists = true,
  nativeBalanceStroops = "100000000",
  minReserveStroops = "15000000",
  spendableXlmStroops = "85000000",
  hasTrustline = true,
  authorized = true,
  usdcBalanceMinor = "5000000000",
  receivingRoomMinor = "900000000000",
  wrongIssuerUsdcCount = 0,
}) {
  return {
    address,
    exists,
    asOfLedger: 1200,
    nativeBalanceStroops,
    minReserveStroops,
    nativeSellingLiabilitiesStroops: "0",
    spendableXlmStroops,
    wrongIssuerUsdcCount,
    usdcTrustline: {
      exists: hasTrustline,
      authorized,
      authorizedToMaintainLiabilities: false,
      clawbackEnabled: false,
      balanceMinor: usdcBalanceMinor,
      limitMinor: "9223372036854775807",
      buyingLiabilitiesMinor: "0",
      sellingLiabilitiesMinor: "0",
      spendableMinor: usdcBalanceMinor,
      receivingRoomMinor,
    },
  };
}

function multiChainDouble(contractsMap) {
  const byId = new Map();
  for (const [id, meta] of Object.entries(contractsMap)) {
    byId.set(id, {
      contractId: id,
      assetCode: meta.assetCode,
      issuer: meta.issuer ?? null,
      statusMode: meta.statusMode ?? "active",
      operator: "test-coordinator",
      record: null,
      replies: new Map(),
      sent: [],
      sendReply: { status: "PENDING" },
      async prepare() {
        const hash = secret();
        return {
          xdr: "unsigned-" + hash,
          hash,
          expires: now() + 120,
          signed: null,
          feeStroops: "100000",
        };
      },
      verify(signed, row) {
        assert.equal(signed, "signed-" + row.hash);
      },
      async send(xdr) {
        this.sent.push(xdr);
        return this.sendReply;
      },
      async status(hash) {
        return (
          this.replies.get(hash) ?? {
            status: "NOT_FOUND",
            latestLedger: 99,
            latestLedgerCloseTime: now(),
            oldestLedgerCloseTime: now() - 86400,
          }
        );
      },
      async absentAfter() {
        return !this.record;
      },
      async state() {
        return { ledger: 100, escrow: this.record, liveUntil: 150000 };
      },
    });
  }
  return {
    byId,
    provider: async (contractId) =>
      byId.get(contractId || Object.keys(contractsMap)[0]),
  };
}

suite("USDC + FX + Multi-Contract", () => {
  let prevDb;
  let prevContracts;
  let prevAdmin;

  test.before(async () => {
    prevDb = process.env.VPAY_DB;
    prevContracts = process.env.VPAY_ESCROW_CONTRACTS;
    prevAdmin = process.env.VPAY_ADMIN_ADDRESS;
    await closeDb();
    delete process.env.DATABASE_URL;
    testDir = mkdtempSync(join(tmpdir(), "vpay-usdc-test-"));
    process.env.VPAY_DB = join(testDir, "usdc.sqlite");
    process.env.VPAY_ESCROW_CONTRACTS = JSON.stringify([
      {
        contractId: "C_USDC_ACTIVE",
        assetCode: "USDC",
        assetType: "credit_alphanum4",
        issuer: DEFAULT_CIRCLE_TESTNET_USDC_ISSUER,
        status: "active",
      },
      {
        contractId: "C_XLM_LEGACY",
        assetCode: "XLM",
        assetType: "native",
        issuer: null,
        status: "legacy_read_only",
      },
    ]);
    resetStellarClients();
    seller = await identity();
    buyer = await identity();
    resolver = await identity();
    administrator = await identity();
    process.env.VPAY_ADMIN_ADDRESS = administrator.address;
    await run("UPDATE users SET resolver=1 WHERE address=?", resolver.address);
    resolver.resolver = 1;
  });

  test.after(async () => {
    resetFxFetcher();
    resetHorizonFetcher();
    resetClassicSubmitter();
    resetStellarClients();
    if (prevContracts === undefined) delete process.env.VPAY_ESCROW_CONTRACTS;
    else process.env.VPAY_ESCROW_CONTRACTS = prevContracts;
    if (prevAdmin === undefined) delete process.env.VPAY_ADMIN_ADDRESS;
    else process.env.VPAY_ADMIN_ADDRESS = prevAdmin;
    await closeDb();
    if (prevDb === undefined) delete process.env.VPAY_DB;
    else process.env.VPAY_DB = prevDb;
    if (testDir) rmSync(testDir, { recursive: true, force: true });
  });

test("multi-contract registry validates SAC and /policy exposes USDC + FX config", async () => {
  const reg = await getContractRegistry();
  assert.equal(reg.length, 2);
  assert.equal(reg[0].assetCode, "USDC");
  assert.equal(
    reg[0].tokenContractId,
    new sdk.Asset("USDC", DEFAULT_CIRCLE_TESTNET_USDC_ISSUER).contractId(
      networkPassphrase(),
    ),
  );
  assert.equal(reg[1].status, "legacy_read_only");

  const res = await http("policy", null);
  assert.equal(res.status, 200);
  const policy = await res.json();
  assert.equal(policy.asset, "USDC");
  assert.equal(policy.usdcIssuer, DEFAULT_CIRCLE_TESTNET_USDC_ISSUER);
  assert.equal(policy.activeContractId, "C_USDC_ACTIVE");
  assert.equal(policy.contracts.length, 2);
  assert.equal(policy.fx.quoteTtlSeconds, 120);

  await assert.rejects(
    () =>
      create(seller, {
        requestId: secret(),
        title: "Legacy XLM blocked",
        description: "desc",
        quantity: 1,
        condition: "new",
        commitments: "ok",
        returnTerms: "ok",
        escrowAsset: "XLM",
        pricingMode: "XLM_FIXED",
        amount: "10000000",
      }),
    (e) => e instanceof ApiError && e.status === 409,
  );
});

test("FX aggregator uses BigInt ceil rounding and fails closed on stale or divergent sources", async () => {
  const math = computeVndQuoteMath({
    priceVnd: "500000",
    fxRateNum: "250000000",
    fxRateDen: "10000",
    spreadBps: 50,
  });
  // 500000 * 10^7 * 1.005 / 25000 = 201000000 (20.1000000 USDC)
  assert.equal(math.roundedUsdcMinor, "201000000");

  // Single source -> FX_UNAVAILABLE
  setFxFetcher(async () => [{ name: "only-one", rate: "25450", fetchedAt: now() }]);
  await assert.rejects(
    () => fetchFxSnapshot(),
    (e) => e instanceof ApiError && e.errorCode === "FX_UNAVAILABLE",
  );

  // Stale source -> FX_UNAVAILABLE
  setFxFetcher(async () => [
    { name: "s1", rate: "25450", fetchedAt: now() - 120 },
    { name: "s2", rate: "25450", fetchedAt: now() },
  ]);
  await assert.rejects(
    () => fetchFxSnapshot(),
    (e) => e instanceof ApiError && e.errorCode === "FX_UNAVAILABLE",
  );

  // Divergent (>150 bps) -> FX_UNAVAILABLE
  setFxFetcher(async () => [
    { name: "s1", rate: "25000", fetchedAt: now() },
    { name: "s2", rate: "26000", fetchedAt: now() },
  ]);
  await assert.rejects(
    () => fetchFxSnapshot(),
    (e) => e instanceof ApiError && e.errorCode === "FX_UNAVAILABLE",
  );

  // Median of 3 healthy sources
  setFxFetcher(async () => [
    { name: "s1", rate: "25400", fetchedAt: now() },
    { name: "s2", rate: "25450", fetchedAt: now() },
    { name: "s3", rate: "25500", fetchedAt: now() },
  ]);
  const snap = await fetchFxSnapshot();
  assert.equal(snap.fxRateDisplay, "25450");
  assert.equal(snap.sources.length, 3);
  resetFxFetcher();
});

test("VND_QUOTED quote lifecycle locks binding_hash, protects pending tx, and preserves Buyer on quote expiry", async () => {
  setFxFetcher(async () => [
    { name: "s1", rate: "25000", fetchedAt: now() },
    { name: "s2", rate: "25000", fetchedAt: now() },
  ]);
  setHorizonFetcher(async (addr) => horizonInfo({ address: addr }));

  const created = await create(seller, {
    requestId: secret(),
    title: "Laptop VND",
    description: "Laptop",
    quantity: 1,
    condition: "Mới",
    commitments: "Nguyên seal",
    returnTerms: "7 ngày",
    pricingMode: "VND_QUOTED",
    amountVnd: "1000000",
  });
  assert.equal(created.pricingMode, "VND_QUOTED");
  assert.equal(created.escrowAsset, "USDC");

  const p = await preview(created.invitation);
  await accept(buyer, created.invitation, p);

  const qRes = await http(`transactions/${created.id}/quotes`, buyer, {});
  assert.equal(qRes.status, 201);
  const q1 = await qRes.json();
  assert.equal(q1.roundedUsdcMinor, "402000000"); // 1M / 25000 * 1.005 = 40.2 USDC

  const { provider, byId } = multiChainDouble({
    C_USDC_ACTIVE: { assetCode: "USDC", issuer: DEFAULT_CIRCLE_TESTNET_USDC_ISSUER },
  });
  const chain = byId.get("C_USDC_ACTIVE");

  const intent1 = await prepare(
    buyer,
    created.id,
    { action: "fund", version: 1, hash: p.hash, quoteId: q1.id },
    provider,
  );
  assert.equal(intent1.quoteId, q1.id);

  // Re-quoting blocked while Processing / pending fund intent
  const qBlocked = await http(`transactions/${created.id}/quotes`, buyer, {});
  assert.equal(qBlocked.status, 409);
  assert.equal((await qBlocked.json()).errorCode, "PENDING_TX_IN_FLIGHT");

  // Simulate Q1 expired on-chain while Buyer reservation is still valid -> Processing -> Reserved (NOT evicted!)
  await run(
    "UPDATE quotes SET expires_at=? WHERE id=?",
    now() - 10,
    q1.id,
  );
  chain.replies.set(intent1.hash, {
    status: "NOT_FOUND",
    latestLedger: 100,
    latestLedgerCloseTime: now() - 5,
    oldestLedgerCloseTime: now() - 86400,
  });
  await reconcile(created.id, chain);

  const afterExpiry = await deal(created.id);
  assert.equal(afterExpiry.phase, "Reserved");
  assert.equal(afterExpiry.buyer, buyer.address);
  assert.equal(afterExpiry.quoteId, null);

  // Buyer takes fresh Q2 at new rate and funds cleanly
  setFxFetcher(async () => [
    { name: "s1", rate: "25450", fetchedAt: now() },
    { name: "s2", rate: "25450", fetchedAt: now() },
  ]);
  const q2 = await createQuote(buyer, created.id);
  const intent2 = await prepare(
    buyer,
    created.id,
    { action: "fund", version: 1, hash: p.hash, quoteId: q2.id },
    provider,
  );
  const dProcessing = await deal(created.id);
  chain.record = {
    phase: 1,
    revision: 1,
    offer: {
      buyer: dProcessing.buyer,
      seller: dProcessing.seller,
      amount: BigInt(q2.roundedUsdcMinor),
      terms: Buffer.from(q2.bindingHash, "hex"),
      inspection: dProcessing.terms.inspection,
      ship_window: dProcessing.terms.ship_window,
      return_window: dProcessing.terms.return_window,
      fund_until: Math.min(dProcessing.reserved_until, q2.expiresAt),
    },
    since: now(),
    deadline: now() + dProcessing.terms.ship_window,
    buyer_share: 0n,
    resolver: null,
  };
  chain.replies.set(intent2.hash, { status: "SUCCESS", ledger: 100 });
  await reconcile(created.id, chain);

  const fundedDeal = await deal(created.id);
  assert.equal(fundedDeal.phase, "Funded");
  assert.equal(fundedDeal.fundedAmountMinor, q2.roundedUsdcMinor);
  assert.equal((await one("SELECT status FROM quotes WHERE id=?", q2.id)).status, "Funded");

  // Decision uses actual locked USDC amount
  await applyState(fundedDeal, {
    ledger: 101,
    escrow: { ...chain.record, phase: 4, revision: 2, resolver: resolver.address },
  });
  await assert.rejects(
    () =>
      prepare(
        resolver,
        created.id,
        {
          action: "decide",
          revision: 2,
          rationale: "too high",
          buyerShare: (BigInt(q2.roundedUsdcMinor) + 1n).toString(),
          needsReturn: false,
        },
        provider,
      ),
    (e) => e instanceof ApiError && e.status === 409,
  );
  resetFxFetcher();
  resetHorizonFetcher();
});

test("preflight enforces Buyer & Seller Circle USDC trustlines, balances, XLM reserves, and changeTrust flow", async () => {
  const created = await create(seller, {
    requestId: secret(),
    title: "USDC Fixed Camera",
    description: "Camera",
    quantity: 1,
    condition: "Mới",
    commitments: "Đủ phụ kiện",
    returnTerms: "7 ngày",
    pricingMode: "USDC_FIXED",
    escrowAsset: "USDC",
    amount: "1000000000", // 100 USDC
  });
  const p = await preview(created.invitation);
  await accept(buyer, created.invitation, p);

  // 1. Missing Buyer trustline + wrong issuer count
  setHorizonFetcher(async (addr) =>
    addr === buyer.address
      ? horizonInfo({ address: addr, hasTrustline: false, wrongIssuerUsdcCount: 1 })
      : horizonInfo({ address: addr }),
  );
  let pf = await preflightDeal(buyer, created.id);
  assert.equal(pf.ok, false);
  assert.equal(pf.errorCode, "TRUSTLINE_MISSING_BUYER");
  assert.equal(pf.buyer.wrongIssuerUsdcCount, 1);

  // 2. Missing Seller trustline blocks Buyer funding
  setHorizonFetcher(async (addr) =>
    addr === seller.address
      ? horizonInfo({ address: addr, hasTrustline: false })
      : horizonInfo({ address: addr }),
  );
  pf = await preflightDeal(buyer, created.id);
  assert.equal(pf.ok, false);
  assert.equal(pf.errorCode, "TRUSTLINE_MISSING_SELLER");

  // 3. Insufficient USDC vs insufficient XLM fee
  setHorizonFetcher(async (addr) =>
    addr === buyer.address
      ? horizonInfo({ address: addr, usdcBalanceMinor: "500000000" })
      : horizonInfo({ address: addr }),
  );
  pf = await preflightDeal(buyer, created.id);
  assert.equal(pf.errorCode, "INSUFFICIENT_USDC");

  setHorizonFetcher(async (addr) =>
    addr === buyer.address
      ? horizonInfo({ address: addr, spendableXlmStroops: "10000" })
      : horizonInfo({ address: addr }),
  );
  pf = await preflightDeal(buyer, created.id);
  assert.equal(pf.errorCode, "INSUFFICIENT_XLM_RESERVE_OR_FEE");

  // 4. All checks pass
  setHorizonFetcher(async (addr) => horizonInfo({ address: addr }));
  const pfRes = await http(`transactions/${created.id}/preflight`, buyer);
  assert.equal(pfRes.status, 200);
  assert.equal((await pfRes.json()).ok, true);

  // 5. changeTrust insufficient XLM check
  setHorizonFetcher(async (addr) =>
    horizonInfo({ address: addr, hasTrustline: false, spendableXlmStroops: "1000000" }),
  );
  const ctFail = await http("wallet/trustline/prepare", buyer, {});
  assert.equal(ctFail.status, 409);
  assert.equal((await ctFail.json()).errorCode, "INSUFFICIENT_XLM_RESERVE_OR_FEE");

  // 6. changeTrust submit verification via mock submitter
  const kp = sdk.Keypair.random();
  const c = await challenge(kp.publicKey());
  const sig = kp
    .sign(sdk.hash(Buffer.from("Stellar Signed Message:\n" + c.message)))
    .toString("base64");
  const sess = await login({ id: c.id, signature: sig });
  const freshUser = { address: kp.publicKey(), token: sess.token };
  const dummyAccount = new sdk.Account(kp.publicKey(), "100");
  const ctTx = new sdk.TransactionBuilder(dummyAccount, {
    fee: "1000",
    networkPassphrase: networkPassphrase(),
  })
    .addOperation(
      sdk.Operation.changeTrust({
        asset: new sdk.Asset("USDC", DEFAULT_CIRCLE_TESTNET_USDC_ISSUER),
      }),
    )
    .setTimeout(60)
    .build();
  ctTx.sign(kp);
  setClassicSubmitter(async (tx) => ({
    hash: tx.hash().toString("hex"),
    status: "Confirmed",
    ledger: 555,
  }));
  const ctSub = await http("wallet/trustline/submit", freshUser, {
    hash: ctTx.hash().toString("hex"),
    signedXdr: ctTx.toXDR(),
  });
  assert.equal(ctSub.status, 202);
  assert.equal((await ctSub.json()).status, "Confirmed");
  resetClassicSubmitter();
  resetHorizonFetcher();
});

test("submit() surfaces synchronous RPC ERROR and dashboard/wallet separate XLM & USDC totals", async () => {
  setHorizonFetcher(async (addr) => horizonInfo({ address: addr }));
  const created = await create(seller, {
    requestId: secret(),
    title: "USDC Sync Err",
    description: "desc",
    quantity: 1,
    condition: "new",
    commitments: "ok",
    returnTerms: "ok",
    pricingMode: "USDC_FIXED",
    escrowAsset: "USDC",
    amount: "250000000",
  });
  const p = await preview(created.invitation);
  await accept(buyer, created.invitation, p);
  const { provider, byId } = multiChainDouble({
    C_USDC_ACTIVE: { assetCode: "USDC", issuer: DEFAULT_CIRCLE_TESTNET_USDC_ISSUER },
    C_XLM_LEGACY: {
      assetCode: "XLM",
      issuer: null,
      statusMode: "legacy_read_only",
    },
  });
  const usdcChain = byId.get("C_USDC_ACTIVE");
  const intent = await prepare(
    buyer,
    created.id,
    { action: "fund", version: 1, hash: p.hash },
    provider,
  );
  usdcChain.sendReply = { status: "ERROR", errorResultXdr: "tx_bad_seq" };
  const subRes = await submit(
    buyer,
    created.id,
    { hash: intent.hash, signedXdr: "signed-" + intent.hash },
    provider,
  );
  assert.equal(subRes.status, "Failed");
  assert.equal(subRes.errorCode, "RPC_TX_REJECTED");
  assert.equal(subRes.errorResultXdr, "tx_bad_seq");
  assert.equal((await one("SELECT status FROM intents WHERE hash=?", intent.hash)).status, "Failed");

  // Create a funded USDC deal and a legacy funded XLM deal in DB and verify per-asset dashboard + multi-contract worker
  const dealUsdcId = secret();
  const dealXlmId = secret();
  const tNow = now();
  for (const [did, cid, asset, issuer, amt] of [
    [dealUsdcId, "C_USDC_ACTIVE", "USDC", DEFAULT_CIRCLE_TESTNET_USDC_ISSUER, "300000000"],
    [dealXlmId, "C_XLM_LEGACY", "XLM", null, "700000000"],
  ]) {
    const termsBody = {
      title: asset + " deal",
      description: "d",
      quantity: 1,
      condition: "c",
      commitments: "c",
      returnTerms: "r",
      amount: amt,
      asset,
      escrowAsset: asset,
      escrowIssuer: issuer,
      inspection: 60,
      ship_window: 60,
      return_window: 60,
      reserve: 900,
      review: 60,
      invite: 600,
      policy: 1,
    };
    const tHash = digest(JSON.stringify([did, 1, termsBody]));
    await run(
      `INSERT INTO deals(
        id,seller,buyer,invite,invite_until,reserved_until,version,phase,revision,deadline,
        next_check,contract,escrow_asset,escrow_issuer,pricing_mode,amount_minor,funded_amount_minor,created
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      did,
      seller.address,
      buyer.address,
      null,
      tNow + 600,
      tNow + 900,
      1,
      "Funded",
      1,
      tNow + 600,
      0,
      cid,
      asset,
      issuer,
      asset === "USDC" ? "USDC_FIXED" : "XLM_FIXED",
      amt,
      amt,
      tNow,
    );
    await run("INSERT INTO terms VALUES(?,?,?,?)", did, 1, tHash, JSON.stringify(termsBody));
    byId.get(cid).record = {
      phase: 1,
      revision: 1,
      offer: {
        buyer: buyer.address,
        seller: seller.address,
        amount: BigInt(amt),
        terms: Buffer.from(tHash, "hex"),
        inspection: 60,
        ship_window: 60,
        return_window: 60,
        fund_until: tNow + 900,
      },
      since: tNow,
      deadline: tNow + 600,
      buyer_share: 0n,
      resolver: null,
    };
  }

  const dash = await dashboard(buyer.address);
  // Buyer has 394891945 (previous VND_QUOTED test) + 300000000 = 694891945 USDC, and 700000000 XLM separately
  assert.equal(dash.totalsByAsset.USDC.buyerLockedMinor, "694891945");
  assert.equal(dash.totalsByAsset.XLM.buyerLockedMinor, "700000000");
  assert.equal(dash.buyerLockedStroops, "700000000"); // XLM only, never summed with USDC!

  const walletRes = await http("wallet", buyer);
  assert.equal(walletRes.status, 200);
  const wJson = await walletRes.json();
  assert.equal(wJson.balancesByAsset.USDC.buyerLockedMinor, "694891945");
  assert.equal(wJson.balancesByAsset.XLM.buyerLockedMinor, "700000000");

  // Multi-contract worker reconciles both XLM legacy and USDC active simultaneously
  const processed = await tick(provider);
  const byDeal = Object.fromEntries(processed.map((x) => [x.id, x.state]));
  assert.equal(byDeal[dealUsdcId], "Funded");
  assert.equal(byDeal[dealXlmId], "Funded");
  resetHorizonFetcher();
});
});
