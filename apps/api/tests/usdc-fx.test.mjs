import test, { suite } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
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
  signQuoteHmac,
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
  resolveContractConfig,
  setClassicSubmitter,
  setHorizonFetcher,
  stellar,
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
      tokenContractId: (meta.assetCode === "USDC"
        ? new sdk.Asset("USDC", meta.issuer)
        : sdk.Asset.native()).contractId(networkPassphrase()),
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

test("named USDC contract enables exact fixed-price checkout alongside XLM", async (t) => {
  const keys = [
    "VPAY_ESCROW_CONTRACTS",
    "VPAY_ESCROW_ASSET",
    "SOROBAN_ESCROW_CONTRACT_ID",
    "SOROBAN_ESCROW_CONTRACT_ID_USDC",
    "SOROBAN_ESCROW_CONTRACT_ID_XLM_LEGACY",
  ];
  const saved = keys.map((key) => [key, process.env[key]]);
  for (const key of keys) delete process.env[key];
  t.after(() => {
    resetHorizonFetcher();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  process.env.SOROBAN_ESCROW_CONTRACT_ID = "C_XLM_ACTIVE";
  const body = {
    requestId: secret(),
    title: "Fixed USDC checkout",
    description: "Camera",
    quantity: 1,
    condition: "Mới",
    commitments: "Đủ phụ kiện",
    returnTerms: "7 ngày",
    pricingMode: "USDC_FIXED",
    escrowAsset: "USDC",
    amount: "125000001",
  };
  assert.equal((await http("transactions", seller, body)).status, 409);

  process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC = "C_NAMED_USDC";
  process.env.SOROBAN_ESCROW_CONTRACT_ID_XLM_LEGACY = "C_OLDER_XLM";
  const policy = await (await http("policy", null)).json();
  assert.equal(policy.activeContractId, "C_NAMED_USDC");
  assert.deepEqual(
    policy.contracts.map(({ contractId, assetCode, status }) => [contractId, assetCode, status]),
    [
      ["C_NAMED_USDC", "USDC", "active"],
      ["C_OLDER_XLM", "XLM", "legacy_read_only"],
      ["C_XLM_ACTIVE", "XLM", "active"],
    ],
  );
  assert.equal((await resolveContractConfig("XLM")).contractId, "C_XLM_ACTIVE");
  assert.equal((await http("transactions", seller, { ...body, escrowAsset: "XLM" })).status, 400);
  assert.equal((await http("transactions", seller, {
    ...body,
    pricingMode: "VND_QUOTED",
    escrowAsset: "XLM",
    amountVnd: "500000",
  })).status, 400);

  const createResponse = await http("transactions", seller, body);
  assert.equal(createResponse.status, 201);
  const created = await createResponse.json();
  const offer = await preview(created.invitation);
  assert.equal(offer.escrowAsset, "USDC");
  assert.equal(offer.contractId, "C_NAMED_USDC");
  assert.equal(offer.amountMinor, body.amount);
  await accept(buyer, created.invitation, offer);
  setHorizonFetcher(async (address) => horizonInfo({ address }));
  const preflight = await preflightDeal(buyer, created.id);
  assert.equal(preflight.ok, true);
  assert.equal(preflight.requiredAmountMinor, body.amount);
  assert.equal(preflight.quote, null);
  process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC = "C_REPLACEMENT_USDC";
  const unavailable = await preflightDeal(buyer, created.id);
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.errorCode, "ESCROW_CONTRACT_UNAVAILABLE");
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

test("preflight enforces Buyer & Seller USDC trustlines, balances, XLM reserves, and changeTrust flow", async () => {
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
  const row = await one("SELECT payload FROM intents WHERE hash=?", intent.hash);
  const authorization = JSON.parse(row.payload);
  assert.equal(authorization.amountMinor, "250000000");
  assert.equal(authorization.termsHash, p.hash);
  assert.equal(authorization.quoteId, undefined);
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

test("FX quoteSecret fails closed in live/production without strong secret and enforces upstream fetchedAt staleness", async (t) => {
  const saved = {
    VPAY_FX_MODE: process.env.VPAY_FX_MODE,
    NODE_ENV: process.env.NODE_ENV,
    VPAY_QUOTE_SECRET: process.env.VPAY_QUOTE_SECRET,
    VPAY_WORKER_SECRET: process.env.VPAY_WORKER_SECRET,
    VPAY_FX_MAX_UPSTREAM_AGE_SECONDS: process.env.VPAY_FX_MAX_UPSTREAM_AGE_SECONDS,
  };
  t.after(() => {
    resetFxFetcher();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const sampleQuote = {
    id: "q-test",
    deal: "d-test",
    terms_version: 1,
    terms_hash: "ab".repeat(32),
    binding_hash: "cd".repeat(32),
    price_vnd: "1000000",
    fx_rate_num: "250000000",
    fx_rate_den: "10000",
    spread_bps: 50,
    rounded_usdc_minor: "402000000",
    expires_at: now() + 120,
  };

  // Live mode without secret -> fails closed with 503 FX_UNAVAILABLE
  process.env.VPAY_FX_MODE = "live";
  delete process.env.VPAY_QUOTE_SECRET;
  delete process.env.VPAY_WORKER_SECRET;
  assert.throws(
    () => signQuoteHmac(sampleQuote),
    (e) => e instanceof ApiError && e.status === 503 && e.errorCode === "FX_UNAVAILABLE",
  );

  // Live mode with short (<32) secret -> still fails closed
  process.env.VPAY_QUOTE_SECRET = "too-short";
  assert.throws(
    () => signQuoteHmac(sampleQuote),
    (e) => e instanceof ApiError && e.status === 503 && e.errorCode === "FX_UNAVAILABLE",
  );

  // Production NODE_ENV even in demo mode without secret -> fails closed
  process.env.VPAY_FX_MODE = "demo";
  process.env.NODE_ENV = "production";
  delete process.env.VPAY_QUOTE_SECRET;
  assert.throws(
    () => signQuoteHmac(sampleQuote),
    (e) => e instanceof ApiError && e.status === 503 && e.errorCode === "FX_UNAVAILABLE",
  );

  // Strong secret (>=32 chars) succeeds in live + production
  process.env.VPAY_FX_MODE = "live";
  process.env.VPAY_QUOTE_SECRET = "a".repeat(32);
  assert.match(signQuoteHmac(sampleQuote), /^[0-9a-f]{64}$/);

  // Upstream fetchedAt staleness enforced even when observedAt is fresh
  process.env.VPAY_FX_MAX_UPSTREAM_AGE_SECONDS = "3600";
  const tNow = now();
  setFxFetcher(async () => [
    { name: "s1", rate: "25450", fetchedAt: tNow - 7200, observedAt: tNow },
    { name: "s2", rate: "25450", fetchedAt: tNow - 10, observedAt: tNow },
  ]);
  await assert.rejects(
    () => fetchFxSnapshot(),
    (e) => e instanceof ApiError && e.status === 503 && e.errorCode === "FX_UNAVAILABLE",
  );

  // Fresh observedAt + within maxUpstreamAgeSeconds succeeds
  setFxFetcher(async () => [
    { name: "s1", rate: "25450", fetchedAt: tNow - 1800, observedAt: tNow },
    { name: "s2", rate: "25450", fetchedAt: tNow - 10, observedAt: tNow },
  ]);
  const snap = await fetchFxSnapshot();
  assert.equal(snap.fxRateDisplay, "25450");
});

test("Soroban RPC client fails over sdk.rpc.Server calls to fallback URL and preserves sanitized rpc() error diagnostics", async (t) => {
  const saved = {
    STELLAR_RPC_URL: process.env.STELLAR_RPC_URL,
    STELLAR_RPC_FALLBACK_URL: process.env.STELLAR_RPC_FALLBACK_URL,
    VPAY_COORDINATOR_SECRET: process.env.VPAY_COORDINATOR_SECRET,
    VPAY_ADMIN_ADDRESS: process.env.VPAY_ADMIN_ADDRESS,
    VPAY_ESCROW_CONTRACTS: process.env.VPAY_ESCROW_CONTRACTS,
  };
  const coord = sdk.Keypair.random();
  const adminKp = sdk.Keypair.random();
  const contractId = "CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA";
  const usdcTokenContract = new sdk.Asset(
    "USDC",
    DEFAULT_CIRCLE_TESTNET_USDC_ISSUER,
  ).contractId(networkPassphrase());

  const configVal = sdk.xdr.ScVal.scvMap([
    new sdk.xdr.ScMapEntry({
      key: sdk.xdr.ScVal.scvSymbol("admin"),
      val: new sdk.Address(adminKp.publicKey()).toScVal(),
    }),
    new sdk.xdr.ScMapEntry({
      key: sdk.xdr.ScVal.scvSymbol("coordinator"),
      val: new sdk.Address(coord.publicKey()).toScVal(),
    }),
    new sdk.xdr.ScMapEntry({
      key: sdk.xdr.ScVal.scvSymbol("token"),
      val: new sdk.Address(usdcTokenContract).toScVal(),
    }),
  ]);
  const instanceEntry = sdk.xdr.LedgerEntryData.contractData(
    new sdk.xdr.ContractDataEntry({
      ext: new sdk.xdr.ExtensionPoint(0),
      contract: new sdk.Address(contractId).toScAddress(),
      key: sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: sdk.xdr.ContractDataDurability.persistent(),
      val: sdk.xdr.ScVal.scvContractInstance(
        new sdk.xdr.ScContractInstance({
          executable: sdk.xdr.ContractExecutable.contractExecutableStellarAsset(),
          storage: [
            new sdk.xdr.ScMapEntry({
              key: sdk.xdr.ScVal.scvSymbol("config"),
              val: configVal,
            }),
          ],
        }),
      ),
    }),
  );

  let forceRpcError = false;
  let primaryHits = 0;
  let fallbackHits = 0;

  const readReqJson = (req) =>
    new Promise((resolve, reject) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString()));
        } catch (err) {
          reject(err);
        }
      });
      req.on("error", reject);
    });

  const primaryServer = createServer(async (req, res) => {
    primaryHits++;
    await readReqJson(req).catch(() => ({}));
    if (forceRpcError) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          error: {
            code: -32602,
            message: `bad params near ${coord.secret()} at https://secret.internal/x`,
          },
        }),
      );
      return;
    }
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "primary offline" }));
  });

  const fallbackServer = createServer(async (req, res) => {
    fallbackHits++;
    const reqBody = await readReqJson(req);
    res.writeHead(200, { "content-type": "application/json" });
    if (forceRpcError) {
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          error: {
            code: -32602,
            message: `bad params near ${coord.secret()} at https://secret.internal/x`,
          },
        }),
      );
      return;
    }
    if (reqBody.method === "getNetwork") {
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            friendbotUrl: "",
            passphrase: networkPassphrase(),
            protocolVersion: 22,
          },
        }),
      );
      return;
    }
    if (reqBody.method === "getLedgerEntries") {
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: {
            latestLedger: 500,
            entries: [
              {
                key: reqBody.params.keys[0],
                xdr: instanceEntry.toXDR("base64"),
                lastModifiedLedgerSeq: 499,
                liveUntilLedgerSeq: 600000,
              },
            ],
          },
        }),
      );
      return;
    }
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } }));
  });

  await Promise.all([
    new Promise((r) => primaryServer.listen(0, "127.0.0.1", r)),
    new Promise((r) => fallbackServer.listen(0, "127.0.0.1", r)),
  ]);
  const primaryPort = primaryServer.address().port;
  const fallbackPort = fallbackServer.address().port;

  process.env.STELLAR_RPC_URL = `http://127.0.0.1:${primaryPort}`;
  process.env.STELLAR_RPC_FALLBACK_URL = `http://127.0.0.1:${fallbackPort}`;
  process.env.VPAY_COORDINATOR_SECRET = coord.secret();
  process.env.VPAY_ADMIN_ADDRESS = adminKp.publicKey();
  process.env.VPAY_ESCROW_CONTRACTS = JSON.stringify([
    {
      contractId,
      assetCode: "USDC",
      assetType: "credit_alphanum4",
      issuer: DEFAULT_CIRCLE_TESTNET_USDC_ISSUER,
      status: "active",
    },
  ]);
  resetStellarClients();

  t.after(async () => {
    resetStellarClients();
    await Promise.all([
      new Promise((r) => primaryServer.close(r)),
      new Promise((r) => fallbackServer.close(r)),
    ]);
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  // Both getNetwork and getContractData should fail over from primary -> fallback
  const client = await stellar(contractId);
  assert.equal(client.contractId, contractId);
  assert(primaryHits >= 2);
  assert(fallbackHits >= 2);

  // rpc() preserves concise sanitized diagnostic + errorCode and never leaks secrets or URLs
  forceRpcError = true;
  await assert.rejects(
    () => client.status("00".repeat(32)),
    (e) =>
      e instanceof ApiError &&
      e.status === 503 &&
      e.errorCode === "RPC_ERROR_NEG_32602" &&
      e.message.includes("code -32602") &&
      !e.message.includes(coord.secret()) &&
      !e.message.includes("secret.internal"),
  );
});

test("submitChangeTrust enforces USDC issuer and positive trustline limit", async (t) => {
  const kp = sdk.Keypair.random();
  const c = await challenge(kp.publicKey());
  const sig = kp
    .sign(sdk.hash(Buffer.from("Stellar Signed Message:\n" + c.message)))
    .toString("base64");
  const sess = await login({ id: c.id, signature: sig });
  const user = { address: kp.publicKey(), token: sess.token };
  setClassicSubmitter(async () => {
    throw new Error("should not submit invalid changeTrust XDR");
  });
  t.after(() => resetClassicSubmitter());

  const makeSignedCt = (asset, limit) => {
    const acct = new sdk.Account(kp.publicKey(), "100");
    const tx = new sdk.TransactionBuilder(acct, {
      fee: "1000",
      networkPassphrase: networkPassphrase(),
    })
      .addOperation(
        sdk.Operation.changeTrust({
          asset,
          ...(limit !== undefined ? { limit } : {}),
        }),
      )
      .setTimeout(60)
      .build();
    tx.sign(kp);
    return { hash: tx.hash().toString("hex"), signedXdr: tx.toXDR() };
  };

  // 1. Wrong issuer USDC rejected
  const wrongIssuer = sdk.Keypair.random().publicKey();
  const badIssuerRes = await http(
    "wallet/trustline/submit",
    user,
    makeSignedCt(new sdk.Asset("USDC", wrongIssuer)),
  );
  assert.equal(badIssuerRes.status, 400);

  // 2. Non-USDC asset rejected
  const badAssetRes = await http(
    "wallet/trustline/submit",
    user,
    makeSignedCt(new sdk.Asset("EURC", DEFAULT_CIRCLE_TESTNET_USDC_ISSUER)),
  );
  assert.equal(badAssetRes.status, 400);

  // 3. Trustline deletion (limit = "0") rejected
  const zeroLimitRes = await http(
    "wallet/trustline/submit",
    user,
    makeSignedCt(new sdk.Asset("USDC", DEFAULT_CIRCLE_TESTNET_USDC_ISSUER), "0"),
  );
  assert.equal(zeroLimitRes.status, 400);
});

test("FX snapshot tolerates malformed rate when 2 healthy sources remain; createQuote enforces 30s cutoff; applyState verifies HMAC", async (t) => {
  t.after(() => {
    resetFxFetcher();
    resetHorizonFetcher();
  });

  // 1 malformed source + 2 valid sources -> succeeds
  setFxFetcher(async () => [
    { name: "bad-nan", rate: "NaN", fetchedAt: now() },
    { name: "s1", rate: "25400", fetchedAt: now() },
    { name: "s2", rate: "25500", fetchedAt: now() },
  ]);
  const snap = await fetchFxSnapshot();
  assert.equal(snap.fxRateDisplay, "25450");
  assert.equal(snap.sources.length, 2);

  // 1 malformed + 1 valid -> fails closed with FX_UNAVAILABLE
  setFxFetcher(async () => [
    { name: "bad-zero", rate: "0", fetchedAt: now() },
    { name: "s1", rate: "25400", fetchedAt: now() },
  ]);
  await assert.rejects(
    () => fetchFxSnapshot(),
    (e) => e instanceof ApiError && e.errorCode === "FX_UNAVAILABLE",
  );

  // Invite preview includes indicativeFx & policy exposes usdcActive + fx.vndPerUsdc
  setFxFetcher(async () => [
    { name: "s1", rate: "25000", fetchedAt: now() },
    { name: "s2", rate: "25000", fetchedAt: now() },
  ]);
  const fxRes = await http("fx", null);
  assert.equal(fxRes.status, 200);
  assert.equal((await fxRes.json()).vndPerUsdc, "25000");

  const policyRes = await http("policy", null);
  assert.equal(policyRes.status, 200);
  const policyJson = await policyRes.json();
  assert.equal(policyJson.usdcActive, true);
  assert.equal(policyJson.xlmActive, false);
  assert.equal(policyJson.fx.vndPerUsdc, "25000");

  const created = await create(seller, {
    requestId: secret(),
    title: "VND Cutoff & HMAC",
    description: "Laptop",
    quantity: 1,
    condition: "Mới",
    commitments: "Ok",
    returnTerms: "7 ngày",
    pricingMode: "VND_QUOTED",
    amountVnd: "1000000",
  });
  const inviteRes = await http(`invites/${created.invitation}`, null);
  assert.equal(inviteRes.status, 200);
  const inviteJson = await inviteRes.json();
  assert.equal(inviteJson.indicativeFx.vndPerUsdc, "25000");
  assert.equal(inviteJson.indicativeFx.indicativeUsdcMinor, "402000000");

  await accept(buyer, created.invitation, inviteJson);

  // Reservation with 20s remaining (< 30s cutoff) blocks createQuote
  await run("UPDATE deals SET reserved_until=? WHERE id=?", now() + 20, created.id);
  const qSoonExpired = await http(`transactions/${created.id}/quotes`, buyer, {});
  assert.equal(qSoonExpired.status, 409);
  assert.equal((await qSoonExpired.json()).errorCode, "RESERVATION_EXPIRED");

  // Restore reservation, create quote, tamper HMAC -> applyState rejects
  await run("UPDATE deals SET reserved_until=? WHERE id=?", now() + 600, created.id);
  const qOk = await createQuote(buyer, created.id);
  await run("UPDATE quotes SET hmac=? WHERE id=?", "0".repeat(64), qOk.id);
  const currentDeal = await deal(created.id);
  await assert.rejects(
    () =>
      applyState(currentDeal, {
        ledger: 101,
        escrow: {
          phase: 1,
          revision: 1,
          offer: {
            buyer: currentDeal.buyer,
            seller: currentDeal.seller,
            amount: BigInt(qOk.roundedUsdcMinor),
            terms: Buffer.from(qOk.bindingHash, "hex"),
            inspection: currentDeal.terms.inspection,
            ship_window: currentDeal.terms.ship_window,
            return_window: currentDeal.terms.return_window,
            fund_until: Math.min(currentDeal.reserved_until, qOk.expiresAt),
          },
          since: now(),
          deadline: now() + currentDeal.terms.ship_window,
          buyer_share: 0n,
          resolver: null,
        },
      }),
    (e) => e instanceof ApiError && e.status === 409,
  );
});

test("USDC claim pre-checks recipient trustline/room/XLM, exposes unclaimed on deal summary, and enriches /wallet & /preflight", async (t) => {
  t.after(() => resetHorizonFetcher());

  const created = await create(seller, {
    requestId: secret(),
    title: "USDC Claim Flow",
    description: "Item",
    quantity: 1,
    condition: "New",
    commitments: "Ok",
    returnTerms: "7d",
    pricingMode: "USDC_FIXED",
    escrowAsset: "USDC",
    amount: "500000000", // 50 USDC
  });
  const p = await preview(created.invitation);
  await accept(buyer, created.invitation, p);

  // Preflight reports requiredXlmStroops including 5 XLM trustline reserve when buyer lacks trustline
  setHorizonFetcher(async (addr) =>
    addr === buyer.address
      ? horizonInfo({ address: addr, hasTrustline: false, wrongIssuerUsdcCount: 2 })
      : horizonInfo({ address: addr }),
  );
  const pfMissing = await preflightDeal(buyer, created.id);
  assert.equal(pfMissing.ok, false);
  assert.equal(pfMissing.errorCode, "TRUSTLINE_MISSING_BUYER");
  assert.equal(pfMissing.requiredXlmStroops, "6001000");

  // /wallet includes address, exists, wrongIssuerUsdcCount, changeTrustReserveStroops, receivingRoomMinor, limitMinor
  const wRes = await http("wallet", buyer);
  assert.equal(wRes.status, 200);
  const wJson = await wRes.json();
  assert.equal(wJson.address, buyer.address);
  assert.equal(wJson.exists, true);
  assert.equal(wJson.wrongIssuerUsdcCount, 2);
  assert.equal(wJson.changeTrustReserveStroops, "5000000");
  assert.equal(wJson.balancesByAsset.USDC.receivingRoomMinor, "900000000000");
  assert.equal(wJson.balancesByAsset.USDC.limitMinor, "9223372036854775807");

  // Healthy preflight reports 1000000 stroops requiredXlmStroops
  setHorizonFetcher(async (addr) => horizonInfo({ address: addr }));
  const pfOk = await preflightDeal(buyer, created.id);
  assert.equal(pfOk.ok, true);
  assert.equal(pfOk.requiredXlmStroops, "1000000");

  // Settle deal with seller_unclaimed_minor = 500000000
  const { provider, byId } = multiChainDouble({
    C_USDC_ACTIVE: { assetCode: "USDC", issuer: DEFAULT_CIRCLE_TESTNET_USDC_ISSUER },
  });
  const chain = byId.get("C_USDC_ACTIVE");
  await run(
    `UPDATE deals SET phase='Released',revision=4,contract='C_USDC_ACTIVE',
     funded_amount_minor='500000000',amount_minor='500000000',buyer_share='0',
     buyer_unclaimed_minor='0',seller_unclaimed_minor='500000000',payout_checked_ledger=500
     WHERE id=?`,
    created.id,
  );

  // Deal summary exposes camelCase unclaimed fields for list/dashboard CTAs
  const summaryRes = await http(`transactions?id=${created.id}`, seller);
  assert.equal(summaryRes.status, 200);
  const summaryList = await summaryRes.json();
  assert.equal(summaryList[0].sellerUnclaimedMinor, "500000000");
  assert.equal(summaryList[0].buyerUnclaimedMinor, "0");

  // Claim pre-checks: missing trustline -> TRUSTLINE_MISSING_SELLER
  setHorizonFetcher(async (addr) => horizonInfo({ address: addr, hasTrustline: false }));
  await assert.rejects(
    () => prepare(seller, created.id, { action: "claim" }, provider),
    (e) => e instanceof ApiError && e.errorCode === "TRUSTLINE_MISSING_SELLER",
  );

  // Unauthorized trustline -> TRUSTLINE_UNAUTHORIZED_SELLER
  setHorizonFetcher(async (addr) => horizonInfo({ address: addr, authorized: false }));
  await assert.rejects(
    () => prepare(seller, created.id, { action: "claim" }, provider),
    (e) => e instanceof ApiError && e.errorCode === "TRUSTLINE_UNAUTHORIZED_SELLER",
  );

  // Receiving room too small -> TRUSTLINE_LIMIT_SELLER
  setHorizonFetcher(async (addr) =>
    horizonInfo({ address: addr, receivingRoomMinor: "100000000" }),
  );
  await assert.rejects(
    () => prepare(seller, created.id, { action: "claim" }, provider),
    (e) => e instanceof ApiError && e.errorCode === "TRUSTLINE_LIMIT_SELLER",
  );

  // Insufficient XLM fee -> INSUFFICIENT_XLM_RESERVE_OR_FEE
  setHorizonFetcher(async (addr) =>
    horizonInfo({ address: addr, spendableXlmStroops: "1000" }),
  );
  await assert.rejects(
    () => prepare(seller, created.id, { action: "claim" }, provider),
    (e) => e instanceof ApiError && e.errorCode === "INSUFFICIENT_XLM_RESERVE_OR_FEE",
  );

  // Healthy seller trustline + room + XLM -> prepare("claim") succeeds
  setHorizonFetcher(async (addr) => horizonInfo({ address: addr }));
  const claimIntent = await prepare(seller, created.id, { action: "claim" }, provider);
  assert.equal(claimIntent.status, "Prepared");
  assert.ok(claimIntent.hash);
  assert.ok(chain);
});

test("/policy exposes readiness diagnostics when unconfigured or registry JSON is invalid", async () => {
  const prevContracts = process.env.VPAY_ESCROW_CONTRACTS;
  const prevUsdc = process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC;
  const prevSingle = process.env.SOROBAN_ESCROW_CONTRACT_ID;
  const prevJury = process.env.SOROBAN_JURY_CONTRACT_ID;
  const prevAdmin = process.env.VPAY_ADMIN_ADDRESS;
  const prevCoord = process.env.VPAY_COORDINATOR_SECRET;
  try {
    delete process.env.VPAY_ESCROW_CONTRACTS;
    delete process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC;
    delete process.env.SOROBAN_ESCROW_CONTRACT_ID;
    delete process.env.SOROBAN_JURY_CONTRACT_ID;
    delete process.env.VPAY_ADMIN_ADDRESS;
    delete process.env.VPAY_COORDINATOR_SECRET;

    const emptyRes = await http("policy", null);
    assert.equal(emptyRes.status, 200);
    const emptyPolicy = await emptyRes.json();
    assert.equal(emptyPolicy.usdcActive, false);
    assert.equal(emptyPolicy.xlmActive, false);
    assert.equal(emptyPolicy.registryError, null);
    assert.deepEqual(emptyPolicy.readiness, {
      hasActiveContract: false,
      hasUsdcContract: false,
      hasXlmContract: false,
      hasJuryContract: false,
      hasAdminAddress: false,
      hasCoordinatorSigner: false,
    });

    process.env.VPAY_ESCROW_CONTRACTS = "{bad-json";
    const errRes = await http("policy", null);
    assert.equal(errRes.status, 200);
    const errPolicy = await errRes.json();
    assert.equal(errPolicy.contracts.length, 0);
    assert.ok(typeof errPolicy.registryError === "string" && errPolicy.registryError.length > 0);
  } finally {
    if (prevContracts !== undefined) process.env.VPAY_ESCROW_CONTRACTS = prevContracts;
    else delete process.env.VPAY_ESCROW_CONTRACTS;
    if (prevUsdc !== undefined) process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC = prevUsdc;
    else delete process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC;
    if (prevSingle !== undefined) process.env.SOROBAN_ESCROW_CONTRACT_ID = prevSingle;
    else delete process.env.SOROBAN_ESCROW_CONTRACT_ID;
    if (prevJury !== undefined) process.env.SOROBAN_JURY_CONTRACT_ID = prevJury;
    else delete process.env.SOROBAN_JURY_CONTRACT_ID;
    if (prevAdmin !== undefined) process.env.VPAY_ADMIN_ADDRESS = prevAdmin;
    else delete process.env.VPAY_ADMIN_ADDRESS;
    if (prevCoord !== undefined) process.env.VPAY_COORDINATOR_SECRET = prevCoord;
    else delete process.env.VPAY_COORDINATOR_SECRET;
  }
});
});
