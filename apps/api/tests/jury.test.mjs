import test, { suite } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import sdk from "@stellar/stellar-sdk";
import { ApiError, digest, networkPassphrase, now, secret } from "../lib/common.mjs";
import { challenge, login } from "../lib/accounts.mjs";
import { all, closeDb, one, run } from "../lib/db.mjs";
import { accept, create, deal, preview } from "../lib/deals.mjs";
import { handle } from "../lib/http.mjs";
import {
  DEFAULT_FIXED_STAKE_MINOR,
  DEFAULT_VOTE_TTL_SECONDS,
  caseIdToHashHex,
  computeVoteCommitmentHash,
  redactPii,
} from "../lib/jury.mjs";
import {
  juryContract,
  resetHorizonFetcher,
  resetJuryContractProvider,
  resetStellarClients,
  setHorizonFetcher,
  setJuryContractProvider,
  usdcIssuer,
} from "../lib/stellar.mjs";
import { tick } from "../lib/worker.mjs";

let testDir;

function makeKeypairAddress() {
  const keys = generateKeyPairSync("ed25519");
  const raw = Buffer.concat([
    Buffer.from([48]),
    keys.publicKey.export({ type: "spki", format: "der" }).subarray(-32),
  ]);
  let crc = 0;
  for (const b of raw) {
    crc ^= b << 8;
    for (let j = 0; j < 8; j++) {
      crc = ((crc << 1) ^ (crc & 32768 ? 4129 : 0)) & 65535;
    }
  }
  const bits = Array.from(
    Buffer.concat([raw, Buffer.from([crc & 255, crc >>> 8])]),
    (b) => b.toString(2).padStart(8, "0"),
  ).join("");
  const address = bits
    .match(/.{5}/g)
    .map((s) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(s, 2)])
    .join("");
  const signChallenge = (message) =>
    sign(
      null,
      Buffer.from(digest("Stellar Signed Message:\n" + message), "hex"),
      keys.privateKey,
    ).toString("base64");
  const hint = sdk.Keypair.fromPublicKey(address).signatureHint();
  const signXdr = (xdr) => {
    const tx = sdk.TransactionBuilder.fromXDR(xdr, networkPassphrase());
    const signature = sign(null, tx.hash(), keys.privateKey);
    tx.signatures.push(new sdk.xdr.DecoratedSignature({ hint, signature }));
    return tx.toXDR();
  };
  return { address, signChallenge, signXdr };
}

function horizonInfo(address, overrides = {}) {
  const {
    exists = true,
    nativeBalanceStroops = "100000000",
    minReserveStroops = "15000000",
    spendableXlmStroops = "85000000",
    hasTrustline = false,
    authorized = false,
    usdcBalanceMinor = "0",
    receivingRoomMinor = "0",
    wrongIssuerUsdcCount = 0,
  } = overrides;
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

function createMockJuryContract() {
  const operatorKp = makeKeypairAddress();
  const dummyContract = new sdk.Contract(sdk.StrKey.encodeContract(Buffer.alloc(32, 7)));
  const pendingOps = new Map();
  const txStatus = new Map();
  const votes = new Map(); // caseIdHex -> Map(juror -> { commitment })
  const settled = new Set();

  return {
    contractId: dummyContract.contractId(),
    assetCode: "USDC",
    operator: operatorKp.address,
    votes,
    settled,
    async prepare(caseIdHex, source, action, data = {}) {
      const passphrase = networkPassphrase();
      const account = new sdk.Account(source, "100");
      const tx = new sdk.TransactionBuilder(account, {
        fee: sdk.BASE_FEE,
        networkPassphrase: passphrase,
      })
        .addOperation(
          dummyContract.call(
            action,
            sdk.xdr.ScVal.scvBytes(Buffer.from(caseIdHex, "hex")),
          ),
        )
        .setTimeout(120)
        .build();
      const hash = tx.hash().toString("hex");
      const unsigned = tx.toXDR();
      const signed =
        source === operatorKp.address ? operatorKp.signXdr(unsigned) : null;
      pendingOps.set(hash, { caseIdHex, source, action, data });
      return {
        hash,
        xdr: unsigned,
        signed,
        expires: Number(tx.timeBounds.maxTime),
        feeStroops: String(tx.fee),
      };
    },
    verify(envelope, intent) {
      const passphrase = networkPassphrase();
      let tx;
      try {
        tx = sdk.TransactionBuilder.fromXDR(envelope, passphrase);
      } catch {
        throw new ApiError(400, "XDR không hợp lệ");
      }
      if (
        !(tx instanceof sdk.Transaction) ||
        tx.source !== intent.actor ||
        tx.hash().toString("hex") !== intent.hash ||
        !tx.signatures.some((sig) =>
          sdk.Keypair.fromPublicKey(intent.actor).verify(tx.hash(), sig.signature()),
        )
      ) {
        throw new ApiError(400, "Giao dịch đã ký khác lệnh đã lưu");
      }
    },
    async send(xdr) {
      const tx = sdk.TransactionBuilder.fromXDR(xdr, networkPassphrase());
      const hash = tx.hash().toString("hex");
      const op = pendingOps.get(hash);
      if (!op) {
        txStatus.set(hash, { status: "FAILED" });
        return { status: "ERROR", errorResultXdr: "UNKNOWN_TX" };
      }
      const { caseIdHex, action, data } = op;
      if (action === "cast_vote") {
        if (settled.has(caseIdHex)) {
          txStatus.set(hash, { status: "FAILED" });
          return { status: "ERROR", errorResultXdr: "ALREADY_SETTLED" };
        }
        const caseVotes = votes.get(caseIdHex) ?? new Map();
        if (caseVotes.has(data.juror)) {
          txStatus.set(hash, { status: "FAILED" });
          return { status: "ERROR", errorResultXdr: "ALREADY_VOTED" };
        }
        caseVotes.set(data.juror, {
          commitment: data.commitment.toLowerCase(),
        });
        votes.set(caseIdHex, caseVotes);
      } else if (action === "reveal_and_settle") {
        if (settled.has(caseIdHex)) {
          txStatus.set(hash, { status: "FAILED" });
          return { status: "ERROR", errorResultXdr: "ALREADY_SETTLED" };
        }
        const caseVotes = votes.get(caseIdHex) ?? new Map();
        let buyerVotes = 0;
        let sellerVotes = 0;
        for (const r of data.reveals || []) {
          const entry = caseVotes.get(r.juror);
          if (!entry) {
            txStatus.set(hash, { status: "FAILED" });
            return { status: "ERROR", errorResultXdr: "JUROR_NOT_VOTED" };
          }
          const preimage = Buffer.concat([
            Buffer.from(caseIdHex, "hex"),
            Buffer.from([Number(r.side)]),
            Buffer.from(r.salt, "hex"),
          ]);
          const expected = createHash("sha256").update(preimage).digest("hex");
          if (expected !== entry.commitment) {
            txStatus.set(hash, { status: "FAILED" });
            return { status: "ERROR", errorResultXdr: "COMMITMENT_MISMATCH" };
          }
          if (Number(r.side) === 1) buyerVotes++;
          else if (Number(r.side) === 2) sellerVotes++;
        }
        if (buyerVotes === sellerVotes) {
          txStatus.set(hash, { status: "FAILED" });
          return { status: "ERROR", errorResultXdr: "TIE" };
        }
        settled.add(caseIdHex);
      }
      txStatus.set(hash, { status: "SUCCESS", ledger: 500 });
      return { status: "PENDING", hash };
    },
    async status(hash) {
      return txStatus.get(hash) ?? { status: "NOT_FOUND" };
    },
  };
}

async function walletIdentity() {
  const kp = makeKeypairAddress();
  const c = await challenge(kp.address);
  const signature = kp.signChallenge(c.message);
  const session = await login({ id: c.id, signature });
  return {
    ...kp,
    token: session.token,
    authenticated: now(),
    resolver: 0,
    disabled: 0,
  };
}

async function http(path, user, body) {
  const method = body !== undefined ? "POST" : "GET";
  return handle(
    new Request("http://localhost:4000/api/v1/" + path, {
      method,
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
        ...(user ? { cookie: "vpay_session=" + user.token } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
    path.split("?")[0].split("/"),
  );
}

async function createLinkedAccount(email, name, { kycStatus = "VERIFIED" } = {}) {
  const reg = await http("auth/register", null, {
    email,
    name,
    password: "vpay jury strong passphrase 123",
    acceptPolicy: true,
  });
  assert.equal(reg.status, 201);
  const token = /^vpay_session=([a-f0-9]{64})/.exec(reg.headers.get("set-cookie"))[1];
  const session = { token, authenticated: now() };
  const acct = await one("SELECT id FROM accounts WHERE email=?", email);
  await run("UPDATE accounts SET email_verified_at=? WHERE id=?", now(), acct.id);

  const kp = makeKeypairAddress();
  const ch = await (await http("auth/wallet/challenge", session, { address: kp.address })).json();
  const verify = await http("auth/wallet/verify", session, {
    id: ch.id,
    signature: kp.signChallenge(ch.message),
  });
  assert.equal(verify.status, 200);

  if (kycStatus) {
    await run(
      `INSERT INTO identity_checks(id, account_id, attempt, status, created, updated)
       VALUES(?,?,1,?,?,?)`,
      secret().slice(0, 32),
      acct.id,
      kycStatus,
      now(),
      now(),
    );
  }

  return {
    id: acct.id,
    accountId: acct.id,
    email,
    name,
    address: kp.address,
    signXdr: kp.signXdr,
    token,
    authenticated: now(),
  };
}

async function seedDisputedDeal(sellerAcct, buyerAcct, opts = {}) {
  const res = await create(
    { address: sellerAcct.address, disabled: 0 },
    {
      requestId: secret(),
      title: opts.title || "Laptop Gaming MSI Katana",
      description: opts.description || "Máy fullbox",
      condition: opts.condition || "Mới 99%",
      commitments: opts.commitments || "Bảo hành 12 tháng",
      returnTerms: opts.returnTerms || "Hoàn trả trong 7 ngày",
      amount: opts.amount || "150000000",
      quantity: 1,
    },
  );
  const p = await preview(res.invitation);
  await accept({ address: buyerAcct.address, disabled: 0 }, res.invitation, p);
  await run(
    "UPDATE deals SET phase=?, revision=2, funded_amount_minor=?, amount_minor=?, contract=? WHERE id=?",
    opts.phase || "Disputed",
    opts.amount || "150000000",
    opts.amount || "150000000",
    opts.contract ?? null,
    res.id,
  );

  const pngHeader = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  const evId = "ev-" + secret().slice(0, 16);
  await run(
    "INSERT INTO evidence(id,deal,actor,name,type,hash,data,at,purpose) VALUES(?,?,?,?,?,?,?,?,?)",
    evId,
    res.id,
    buyerAcct.address,
    opts.evidenceName || "anh_chup_0912345678.png",
    "image/png",
    digest(pngHeader),
    pngHeader,
    now(),
    "evidence",
  );

  return { dealId: res.id, evidenceId: evId };
}

async function makeArbitratorAccount(index) {
  return createLinkedAccount(
    `arb-${index}-${secret().slice(0, 6)}@vpay.test`,
    `Trọng tài ${index}`,
    { kycStatus: null },
  );
}

async function voteOnchainViaHttp(caseId, voter, choice) {
  const salt = secret();
  const commitmentHash = computeVoteCommitmentHash(caseId, choice, salt);
  const prepRes = await http(`jury/cases/${caseId}/vote/prepare`, voter, {
    walletAddress: voter.address,
    commitmentHash,
  });
  assert.equal(prepRes.status, 200);
  const prep = await prepRes.json();
  assert.equal(prep.stakeMinor, "0");
  const signedXdr = voter.signXdr(prep.xdr);
  const subRes = await http(`jury/cases/${caseId}/vote/submit`, voter, {
    walletAddress: voter.address,
    hash: prep.hash,
    signedXdr,
    choice,
    salt,
    commitmentHash,
  });
  assert.equal(subRes.status, 200);
  return subRes.json();
}

suite("Unlimited Zero-Stake Contract-Signed Arbitration", () => {
  let prevDb;
  let prevVoteTtl;
  let prevPollMs;
  let seller;
  let buyer;
  let walletOnly;
  let arbitrators = [];
  let horizonOverrides = new Map();
  let mockContract;

  test.before(async () => {
    prevDb = process.env.VPAY_DB;
    prevVoteTtl = process.env.VPAY_JURY_VOTE_TTL;
    prevPollMs = process.env.VPAY_SOROBAN_POLL_MS;
    await closeDb();
    delete process.env.DATABASE_URL;
    testDir = mkdtempSync(join(tmpdir(), "vpay-jury-test-"));
    process.env.VPAY_DB = join(testDir, "jury.sqlite");
    delete process.env.VPAY_JURY_VOTE_TTL; // test true default of 3 days (259200s)
    process.env.VPAY_SOROBAN_POLL_MS = "0";

    mockContract = createMockJuryContract();
    setJuryContractProvider(async () => mockContract);
    setHorizonFetcher(async (address) =>
      horizonInfo(address, horizonOverrides.get(address) || {}),
    );

    walletOnly = await walletIdentity();
    seller = await createLinkedAccount("seller-main@vpay.test", "Nguyễn Văn Bán");
    buyer = await createLinkedAccount("buyer-main@vpay.test", "Trần Thị Mua");

    arbitrators = [];
    for (let i = 1; i <= 12; i++) {
      arbitrators.push(await makeArbitratorAccount(i));
    }
  });

  test.after(async () => {
    resetHorizonFetcher();
    resetJuryContractProvider();
    resetStellarClients();
    await closeDb();
    if (prevDb === undefined) delete process.env.VPAY_DB;
    else process.env.VPAY_DB = prevDb;
    if (prevVoteTtl === undefined) delete process.env.VPAY_JURY_VOTE_TTL;
    else process.env.VPAY_JURY_VOTE_TTL = prevVoteTtl;
    if (prevPollMs === undefined) delete process.env.VPAY_SOROBAN_POLL_MS;
    else process.env.VPAY_SOROBAN_POLL_MS = prevPollMs;
    rmSync(testDir, { recursive: true, force: true });
  });

  test("allows any account (no KYC/completed deals/stake required) and disables legacy stake endpoints", async () => {
    assert.equal(DEFAULT_FIXED_STAKE_MINOR, "0");
    assert.equal(DEFAULT_VOTE_TTL_SECONDS, 259200);

    // Wallet-only non-staff user is rejected with 403
    const walletRes = await http("jury/profile", walletOnly);
    assert.equal(walletRes.status, 403);

    // Brand-new account with NO KYC and NO completed deals is eligible
    const newcomer = await createLinkedAccount("newcomer@vpay.test", "Người Dùng Mới", {
      kycStatus: null,
    });
    const prof = await (await http("jury/profile", newcomer)).json();
    assert.equal(prof.eligible, true);
    assert.equal(prof.fixedStakeMinor, "0");
    assert.equal(prof.availableStakeMinor, "0");

    // Legacy deposit/withdraw/invitations return 410 (no staking / no fixed 9-juror draw)
    const depRes = await http("jury/stake/deposit", newcomer, {
      amountMinor: "20000000",
      requestId: "dep-" + secret().slice(0, 8),
    });
    assert.equal(depRes.status, 410);
    const wdRes = await http("jury/stake/withdraw", newcomer, {
      amountMinor: "20000000",
      requestId: "wd-" + secret().slice(0, 8),
    });
    assert.equal(wdRes.status, 410);
  });

  test("3-day default window, buyer/seller excluded from seeing complaint, unlimited arbitrators vote via contract with 0 USDC, and vote counts stay hidden until resolved", async () => {
    const { dealId, evidenceId } = await seedDisputedDeal(seller, buyer, {
      title: "Điện thoại iPhone 15 của Nguyễn Văn Bán",
      evidenceName: "hoa_don_0987654321.png",
    });

    const createRes = await http("jury/cases", buyer, {
      dealId,
      reason: "Hàng gửi sai mô tả từ Nguyễn Văn Bán, SĐT 0912345678",
      summary:
        "Địa chỉ giao tại số nhà 123 đường Nguyễn Huệ, Quận 1, TP.HCM. Email buyer@example.com, CCCD 079095001234, ví " +
        seller.address,
      category: "Hàng không đúng mô tả",
      evidenceIds: [evidenceId],
      requestId: "case-" + secret().slice(0, 10),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    // Immediately open for voting for 3 days (259200s), unlimited arbitrators, counts hidden!
    assert.equal(created.status, "Voting_Hidden");
    assert.equal(created.requiredJurors, null);
    assert.equal(created.committedCount, null);
    assert.equal(created.winnerSide, null);
    assert.equal(created.buyerVotes, null);
    assert.equal(created.sellerVotes, null);
    const ttl = created.votingDeadline - created.createdAt;
    assert.ok(ttl >= 259190 && ttl <= 259210, `Expected 3-day TTL (~259200s), got ${ttl}`);

    // Verify PII masking
    assert.equal(created.redactedSummary.includes("0912345678"), false);
    assert.equal(created.redactedSummary.includes("buyer@example.com"), false);
    assert.equal(created.redactedSummary.includes("079095001234"), false);
    assert.equal(created.redactedSummary.includes("Nguyễn Huệ"), false);
    assert.equal(created.redactedSummary.includes("Nguyễn Văn Bán"), false);
    assert.equal(created.redactedSummary.includes(seller.address), false);

    // Buyer and Seller CANNOT see the complaint in jury/feed, status, courtroom, evidence, or vote!
    const buyerFeed = await (await http("jury/feed?tab=community", buyer)).json();
    assert.equal(buyerFeed.items.some((p) => p.caseId === created.caseId), false);
    const sellerFeed = await (await http("jury/feed?tab=community", seller)).json();
    assert.equal(sellerFeed.items.some((p) => p.caseId === created.caseId), false);

    assert.equal((await http(`jury/cases/${created.caseId}/status`, buyer)).status, 403);
    assert.equal((await http(`jury/cases/${created.caseId}/status`, seller)).status, 403);
    assert.equal((await http(`jury/cases/${created.caseId}/courtroom`, buyer)).status, 403);
    assert.equal((await http(`jury/cases/${created.caseId}/courtroom`, seller)).status, 403);
    assert.equal(
      (await http(`jury/cases/${created.caseId}/evidence/${evidenceId}`, buyer)).status,
      403,
    );
    assert.equal(
      (await http(`jury/cases/${created.caseId}/vote/preflight?walletAddress=${buyer.address}`, buyer)).status,
      403,
    );

    // Anyone else (any arbitrator) CAN see the complaint on the feed, open courtroom, and view evidence
    const arb0 = arbitrators[0];
    const arbFeed = await (await http("jury/feed?tab=community", arb0)).json();
    const feedCard = arbFeed.items.find((p) => p.caseId === created.caseId);
    assert.ok(feedCard);
    assert.equal(feedCard.winnerSide, undefined);
    assert.equal(feedCard.buyerVotes, undefined);
    assert.equal(feedCard.committedCount, undefined);
    assert.equal(feedCard.dealId, undefined);
    assert.equal(feedCard.hasVoted, false);

    const court0 = await (await http(`jury/cases/${created.caseId}/courtroom`, arb0)).json();
    assert.equal(court0.watermarkText, "CHỨNG CỨ MẬT - VPAY JURY");
    assert.equal(court0.evidence.length, 1);
    assert.equal(court0.fixedStakeMinor, "0");
    assert.equal(court0.stakeMinor, "0");
    assert.equal(court0.revealedOutcome, null);
    assert.equal((await http(`jury/cases/${created.caseId}/evidence/${evidenceId}`, arb0)).status, 200);

    // Preflight: NO USDC trustline or USDC balance required (only activated wallet + XLM fee)!
    horizonOverrides.set(arb0.address, { hasTrustline: false, usdcBalanceMinor: "0" });
    const pfNoUsdc = await (
      await http(`jury/cases/${created.caseId}/vote/preflight?walletAddress=${arb0.address}`, arb0)
    ).json();
    assert.equal(pfNoUsdc.ok, true);
    assert.equal(pfNoUsdc.stakeMinor, "0");

    // Insufficient XLM still fails preflight
    horizonOverrides.set(arb0.address, { spendableXlmStroops: "500000" });
    const pfLowXlm = await (
      await http(`jury/cases/${created.caseId}/vote/preflight?walletAddress=${arb0.address}`, arb0)
    ).json();
    assert.equal(pfLowXlm.ok, false);
    assert.equal(pfLowXlm.errorCode, "INSUFFICIENT_XLM_RESERVE_OR_FEE");
    horizonOverrides.delete(arb0.address);

    // All 12 arbitrators (> 9!) sign contract to vote: 9 SELLER, 3 BUYER
    for (let i = 0; i < 12; i++) {
      const choice = i < 9 ? "SELLER" : "BUYER";
      const res = await voteOnchainViaHttp(created.caseId, arbitrators[i], choice);
      assert.equal(res.caseStatus, "Voting_Hidden");
      assert.equal(res.autoTallied, false);
      assert.equal(res.stakeMinor, "0");
      assert.equal(res.committedCount, undefined);
      assert.ok(/^[0-9a-f]{64}$/.test(res.voteTxHash));
    }

    // Double vote rejected (409)
    const saltDup = secret();
    const dupPrep = await http(`jury/cases/${created.caseId}/vote/prepare`, arb0, {
      walletAddress: arb0.address,
      commitmentHash: computeVoteCommitmentHash(created.caseId, "BUYER", saltDup),
    });
    assert.equal(dupPrep.status, 409);

    // During voting: vote count MUST be hidden everywhere!
    const midStatus = await (await http(`jury/cases/${created.caseId}/status`, arb0)).json();
    assert.equal(midStatus.status, "Voting_Hidden");
    assert.equal(midStatus.committedCount, null);
    assert.equal(midStatus.selectedCount, null);
    assert.equal(midStatus.winnerSide, null);
    assert.equal(midStatus.buyerVotes, null);
    assert.equal(midStatus.sellerVotes, null);

    // History while voting is still open hides myChoice, winnerSide, voteSplit
    const midHist = await (await http("jury/history", arb0)).json();
    const midHistItem = midHist.items.find((x) => x.caseId === created.caseId);
    assert.ok(midHistItem);
    assert.equal(midHistItem.myChoice, null);
    assert.equal(midHistItem.winnerSide, null);
    assert.equal(midHistItem.voteSplit, null);

    // Cannot trigger tally early before 3-day deadline passes
    const earlyReveal = await http(`jury/cases/${created.caseId}/reveal`, arb0, {});
    assert.equal(earlyReveal.status, 409);

    // Simulate 3-day voting deadline expiry -> worker tick() tallies all 12 votes (9-3 SELLER wins!)
    await run("UPDATE jury_cases SET voting_deadline=? WHERE id=?", now() - 10, created.caseId);
    await tick();

    assert.ok(mockContract.settled.has(caseIdToHashHex(created.caseId)));

    const finalStatus = await (await http(`jury/cases/${created.caseId}/status`, arb0)).json();
    assert.equal(finalStatus.status, "Resolved");
    assert.equal(finalStatus.winnerSide, "SELLER");
    assert.equal(finalStatus.buyerVotes, 3);
    assert.equal(finalStatus.sellerVotes, 9);
    assert.equal(finalStatus.committedCount, 12);

    // Deal transitioned to Released
    const settledDeal = await deal(dealId);
    assert.equal(settledDeal.phase, "Released");
    assert.equal(settledDeal.buyer_share, "0");

    // Resolved tab shows final verdict & vote count for non-parties, still excludes buyer/seller
    const resolvedFeed = await (await http("jury/feed?tab=resolved", arb0)).json();
    const resolvedPost = resolvedFeed.items.find((x) => x.caseId === created.caseId);
    assert.equal(resolvedPost.winnerSide, "SELLER");
    assert.equal(resolvedPost.sellerVotes, 9);
    assert.equal(resolvedPost.buyerVotes, 3);

    // History after resolution shows voteSplit and reputation updates (0 USDC stake/reward)
    const afterHist = await (await http("jury/history", arb0)).json();
    const afterItem = afterHist.items.find((x) => x.caseId === created.caseId);
    assert.equal(afterItem.voteSplit, "9-3");
    assert.equal(afterItem.myChoice, "SELLER");
    assert.equal(afterItem.stakeMinor, "0");
    assert.equal(afterItem.totalEarnedMinor, "0");
    assert.equal(afterItem.reputationDelta, 10);
  });

  test("ReturnDisputed buyer win triggers REFUND_TO_BUYER, and 0-vote or tie deadline extends instead of failing", async () => {
    const { dealId } = await seedDisputedDeal(seller, buyer, {
      title: "Máy ảnh Mirrorless hoàn trả bị từ chối",
      phase: "ReturnDisputed",
      amount: "120000000",
    });

    const created = await (
      await http("jury/cases", seller, {
        dealId,
        reason: "Kiểm tra hàng hoàn không đạt",
        summary: "Người mua chứng minh đóng gói đúng quy định",
        category: "Tranh chấp hàng hoàn",
        requestId: "case-ret-" + secret().slice(0, 8),
      })
    ).json();
    assert.equal(created.status, "Voting_Hidden");

    // 1. Zero votes after 3 days -> deadline extends cleanly
    const oldDeadline = now() - 10;
    await run("UPDATE jury_cases SET voting_deadline=? WHERE id=?", oldDeadline, created.caseId);
    await tick();
    const afterZero = await one("SELECT status, voting_deadline, reassign_count FROM jury_cases WHERE id=?", created.caseId);
    assert.equal(afterZero.status, "Voting_Hidden");
    assert.ok(Number(afterZero.voting_deadline) > now());
    assert.equal(Number(afterZero.reassign_count), 1);

    // 2. Tie (1 BUYER, 1 SELLER) after deadline -> extends deadline cleanly
    await voteOnchainViaHttp(created.caseId, arbitrators[0], "BUYER");
    await voteOnchainViaHttp(created.caseId, arbitrators[1], "SELLER");
    await run("UPDATE jury_cases SET voting_deadline=? WHERE id=?", now() - 10, created.caseId);
    await tick();
    const afterTie = await one("SELECT status, voting_deadline, reassign_count FROM jury_cases WHERE id=?", created.caseId);
    assert.equal(afterTie.status, "Voting_Hidden");
    assert.ok(Number(afterTie.voting_deadline) > now());
    assert.equal(Number(afterTie.reassign_count), 2);

    // 3. Tie-breaker BUYER vote -> next deadline tick resolves 2-1 BUYER -> REFUND_TO_BUYER
    await voteOnchainViaHttp(created.caseId, arbitrators[2], "BUYER");
    await run("UPDATE jury_cases SET voting_deadline=? WHERE id=?", now() - 10, created.caseId);
    await tick();

    const finalStatus = await (await http(`jury/cases/${created.caseId}/status`, arbitrators[0])).json();
    assert.equal(finalStatus.status, "Resolved");
    assert.equal(finalStatus.winnerSide, "BUYER");
    assert.equal(finalStatus.buyerVotes, 2);
    assert.equal(finalStatus.sellerVotes, 1);
    assert.equal(finalStatus.settlementAction, "REFUND_TO_BUYER");

    const updatedDeal = await deal(dealId);
    assert.equal(updatedDeal.phase, "Refunded");
    assert.equal(updatedDeal.buyer_share, "120000000");
  });

  test("redactPii and 65-byte shared commitment hash spec match Soroban & WebCrypto", () => {
    const res = redactPii(
      "Anh Trần Văn A (0901.234.567 / +84 912 345 678) ở số nhà 45 đường Lê Lợi, Phường Bến Nghé, Quận 1, TP.HCM, CCCD: 079098001122, mail test.user@vpay.vn",
      [{ role: "BUYER", name: "Trần Văn A" }],
    );
    assert.equal(res.text.includes("0901.234.567"), false);
    assert.equal(res.text.includes("912 345 678"), false);
    assert.equal(res.text.includes("Lê Lợi"), false);
    assert.equal(res.text.includes("079098001234"), false);
    assert.equal(res.text.includes("test.user@vpay.vn"), false);
    assert.equal(res.text.includes("Trần Văn A"), false);
    assert.ok(res.piiMaskedCount >= 5);

    const caseId = "case-65byte-spec-test";
    const saltHex = "ab".repeat(32);
    const caseBytes = createHash("sha256").update(Buffer.from(caseId, "utf8")).digest();
    const expectedBuyer = createHash("sha256")
      .update(Buffer.concat([caseBytes, Buffer.from([1]), Buffer.from(saltHex, "hex")]))
      .digest("hex");
    const expectedSeller = createHash("sha256")
      .update(Buffer.concat([caseBytes, Buffer.from([2]), Buffer.from(saltHex, "hex")]))
      .digest("hex");
    assert.equal(computeVoteCommitmentHash(caseId, "BUYER", saltHex), expectedBuyer);
    assert.equal(computeVoteCommitmentHash(caseId, "SELLER", saltHex), expectedSeller);
    assert.equal(caseIdToHashHex(caseId), caseBytes.toString("hex"));
  });

  test("juryContract() verifies on-ledger config, prepares cast_vote with coordinator auth, and reveal_and_settle alphabetical ScMap", async (t) => {
    const saved = {
      STELLAR_RPC_URL: process.env.STELLAR_RPC_URL,
      STELLAR_RPC_FALLBACK_URL: process.env.STELLAR_RPC_FALLBACK_URL,
      VPAY_COORDINATOR_SECRET: process.env.VPAY_COORDINATOR_SECRET,
      VPAY_ADMIN_ADDRESS: process.env.VPAY_ADMIN_ADDRESS,
      SOROBAN_JURY_CONTRACT_ID: process.env.SOROBAN_JURY_CONTRACT_ID,
    };
    const coord = sdk.Keypair.random();
    const adminKp = sdk.Keypair.random();
    const jurorKp = sdk.Keypair.random();
    const contractId = "CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA";
    const usdcTokenContract = new sdk.Asset("USDC", usdcIssuer()).contractId(networkPassphrase());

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

    const accountEntry = (addr) =>
      sdk.xdr.LedgerEntryData.account(
        new sdk.xdr.AccountEntry({
          accountId: sdk.Keypair.fromPublicKey(addr).xdrPublicKey(),
          balance: sdk.xdr.Int64.fromString("1000000000"),
          seqNum: sdk.xdr.SequenceNumber.fromString("100"),
          numSubEntries: 0,
          inflationDest: null,
          flags: 0,
          homeDomain: "",
          thresholds: Buffer.from([1, 0, 0, 0]),
          signers: [],
          ext: new sdk.xdr.AccountEntryExt(0),
        }),
      );

    let lastRevealTxXdr = null;

    const rpcServer = createServer(async (req, res) => {
      const sendJson = (status, payload) => {
        res.writeHead(status, { "content-type": "application/json", connection: "close" });
        res.end(JSON.stringify(payload));
      };
      try {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString());
        if (body.method === "getNetwork") {
          sendJson(200, {
            jsonrpc: "2.0",
            id: 1,
            result: { friendbotUrl: "", passphrase: networkPassphrase(), protocolVersion: 22 },
          });
          return;
        }
        if (body.method === "getLedgerEntries") {
          const keyXdr = body.params.keys[0];
          const lk = sdk.xdr.LedgerKey.fromXDR(keyXdr, "base64");
          let entryData;
          if (lk.switch().name === "account") {
            const addr = sdk.StrKey.encodeEd25519PublicKey(
              lk.account().accountId().ed25519(),
            );
            entryData = accountEntry(addr);
          } else {
            entryData = instanceEntry;
          }
          sendJson(200, {
            jsonrpc: "2.0",
            id: 1,
            result: {
              latestLedger: 500,
              entries: [
                {
                  key: keyXdr,
                  xdr: entryData.toXDR("base64"),
                  lastModifiedLedgerSeq: 499,
                  liveUntilLedgerSeq: 600000,
                },
              ],
            },
          });
          return;
        }
        if (body.method === "simulateTransaction") {
          const tx = sdk.TransactionBuilder.fromXDR(body.params.transaction, networkPassphrase());
          const invokeOp = tx.operations[0];
          const fnName = invokeOp.func.invokeContract().functionName().toString();
          const fnArgs = invokeOp.func.invokeContract().args();
          let auth = [];
          const retval = sdk.xdr.ScVal.scvVoid();
          if (fnName === "cast_vote") {
            const coordAuth = new sdk.xdr.SorobanAuthorizationEntry({
              credentials: sdk.xdr.SorobanCredentials.sorobanCredentialsAddress(
                new sdk.xdr.SorobanAddressCredentials({
                  address: new sdk.Address(coord.publicKey()).toScAddress(),
                  nonce: sdk.xdr.Int64.fromString("42"),
                  signatureExpirationLedger: 500,
                  signature: sdk.xdr.ScVal.scvVec([]),
                }),
              ),
              rootInvocation: new sdk.xdr.SorobanAuthorizedInvocation({
                function: sdk.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
                  new sdk.xdr.InvokeContractArgs({
                    contractAddress: new sdk.Address(contractId).toScAddress(),
                    functionName: "cast_vote",
                    args: fnArgs,
                  }),
                ),
                subInvocations: [],
              }),
            });
            auth = [coordAuth.toXDR("base64")];
          } else if (fnName === "reveal_and_settle") {
            lastRevealTxXdr = body.params.transaction;
          }
          sendJson(200, {
            jsonrpc: "2.0",
            id: 1,
            result: {
              latestLedger: 500,
              minResourceFee: "50000",
              transactionData: new sdk.SorobanDataBuilder()
                .setResourceFee(50000)
                .build()
                .toXDR("base64"),
              results: [{ auth, xdr: retval.toXDR("base64") }],
            },
          });
          return;
        }
        sendJson(200, { jsonrpc: "2.0", id: 1, result: { ok: true } });
      } catch (err) {
        sendJson(500, { error: String(err?.stack || err) });
      }
    });

    await new Promise((r) => rpcServer.listen(0, "127.0.0.1", r));
    const port = rpcServer.address().port;

    resetJuryContractProvider();
    resetStellarClients();
    process.env.STELLAR_RPC_URL = `http://127.0.0.1:${port}`;
    delete process.env.STELLAR_RPC_FALLBACK_URL;
    process.env.VPAY_COORDINATOR_SECRET = coord.secret();
    process.env.VPAY_ADMIN_ADDRESS = adminKp.publicKey();
    process.env.SOROBAN_JURY_CONTRACT_ID = contractId;

    t.after(async () => {
      setJuryContractProvider(async () => mockContract);
      resetStellarClients();
      rpcServer.closeAllConnections?.();
      await new Promise((r) => rpcServer.close(r));
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });

    const client = await juryContract();
    assert.equal(client.contractId, contractId);
    assert.equal(client.operator, coord.publicKey());

    const caseIdHex = caseIdToHashHex("real-rpc-test-case");
    const saltHex = "cd".repeat(32);
    const commitment = computeVoteCommitmentHash("real-rpc-test-case", "BUYER", saltHex);

    // 1. cast_vote prepares unsigned tx with coordinator auth entry signed (zero stake)
    const votePrep = await client.prepare(caseIdHex, jurorKp.publicKey(), "cast_vote", {
      juror: jurorKp.publicKey(),
      commitment,
    });
    assert.equal(votePrep.signed, null);
    const voteTx = sdk.TransactionBuilder.fromXDR(votePrep.xdr, networkPassphrase());
    voteTx.sign(jurorKp);
    client.verify(voteTx.toXDR(), { actor: jurorKp.publicKey(), hash: votePrep.hash });

    // Wrong signer fails verify()
    const badTx = sdk.TransactionBuilder.fromXDR(votePrep.xdr, networkPassphrase());
    badTx.sign(adminKp);
    assert.throws(
      () => client.verify(badTx.toXDR(), { actor: jurorKp.publicKey(), hash: votePrep.hash }),
      /Giao dịch đã ký khác lệnh đã lưu/,
    );

    // 2. reveal_and_settle encodes RevealInput keys alphabetically (juror, salt, side) & signs as coordinator
    const revealPrep = await client.prepare(caseIdHex, coord.publicKey(), "reveal_and_settle", {
      reveals: [{ juror: jurorKp.publicKey(), side: 1, salt: saltHex }],
    });
    assert.ok(revealPrep.signed);
    const rawRevealTx = sdk.TransactionBuilder.fromXDR(lastRevealTxXdr, networkPassphrase());
    const vecVal = rawRevealTx.operations[0].func.invokeContract().args()[1].vec()[0];
    const mapKeys = vecVal.map().map((e) => e.key().sym().toString());
    assert.deepEqual(mapKeys, ["juror", "salt", "side"]);
  });
});
