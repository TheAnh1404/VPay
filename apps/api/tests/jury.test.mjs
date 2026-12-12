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
    hasTrustline = true,
    authorized = true,
    usdcBalanceMinor = "500000000",
    receivingRoomMinor = "900000000000",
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
  const votes = new Map(); // caseIdHex -> Map(juror -> { amount, commitment })
  const claims = new Map(); // `${caseIdHex}:${juror}` -> bigint
  const settled = new Set();

  return {
    contractId: dummyContract.contractId(),
    assetCode: "USDC",
    operator: operatorKp.address,
    votes,
    claims,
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
      if (action === "stake_vote") {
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
          amount: BigInt(data.amount),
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
        const revealedByJuror = new Map();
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
          revealedByJuror.set(r.juror, Number(r.side));
          if (Number(r.side) === 1) buyerVotes++;
          else if (Number(r.side) === 2) sellerVotes++;
        }
        if (buyerVotes === sellerVotes) {
          txStatus.set(hash, { status: "FAILED" });
          return { status: "ERROR", errorResultXdr: "TIE" };
        }
        const winnerSide = buyerVotes > sellerVotes ? 1 : 2;
        const winners = [];
        let loserStaked = 0n;
        for (const [juror, entry] of caseVotes.entries()) {
          if (revealedByJuror.get(juror) === winnerSide) winners.push([juror, entry]);
          else loserStaked += entry.amount;
        }
        const wCount = BigInt(winners.length);
        const perWinner = loserStaked / wCount;
        const rem = loserStaked % wCount;
        winners.forEach(([juror, entry], idx) => {
          const amount = entry.amount + perWinner + (BigInt(idx) < rem ? 1n : 0n);
          claims.set(`${caseIdHex}:${juror}`, amount);
        });
        settled.add(caseIdHex);
      } else if (action === "claim") {
        const key = `${caseIdHex}:${data.juror}`;
        const amt = claims.get(key) ?? 0n;
        if (amt <= 0n) {
          txStatus.set(hash, { status: "FAILED" });
          return { status: "ERROR", errorResultXdr: "NOTHING_TO_CLAIM" };
        }
        claims.delete(key);
      }
      txStatus.set(hash, { status: "SUCCESS", ledger: 500 });
      return { status: "PENDING", hash };
    },
    async status(hash) {
      return txStatus.get(hash) ?? { status: "NOT_FOUND" };
    },
    async claimable(caseIdHex, jurorAddress) {
      return (claims.get(`${caseIdHex}:${jurorAddress}`) ?? 0n).toString();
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

async function seedCompletedDeal(sellerAddr, buyerAddr, title = "Giao dịch mẫu hoàn tất") {
  const res = await create(
    { address: sellerAddr, disabled: 0 },
    {
      requestId: secret(),
      title,
      description: "Mô tả hợp lệ",
      condition: "Mới 100%",
      commitments: "Đúng cam kết",
      returnTerms: "Hoàn đủ phụ kiện",
      amount: "50000000",
      quantity: 1,
    },
  );
  const p = await preview(res.invitation);
  await accept({ address: buyerAddr, disabled: 0 }, res.invitation, p);
  await run(
    "UPDATE deals SET phase='Released', revision=3, funded_amount_minor='50000000', amount_minor='50000000' WHERE id=?",
    res.id,
  );
  return res.id;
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

  // Attach sample evidence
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

async function makeEligibleReadyJuror(index, counterPartyAddr) {
  const juror = await createLinkedAccount(
    `juror-${index}-${secret().slice(0, 6)}@vpay.test`,
    `Thẩm phán ${index}`,
    { kycStatus: "VERIFIED" },
  );
  await seedCompletedDeal(juror.address, counterPartyAddr);

  const readyRes = await http("jury/profile/ready", juror, { ready: true });
  assert.equal(readyRes.status, 200);
  return juror;
}

async function voteOnchainViaHttp(caseId, juror, choice) {
  const salt = secret();
  const commitmentHash = computeVoteCommitmentHash(caseId, choice, salt);
  const prepRes = await http(`jury/cases/${caseId}/vote/prepare`, juror, {
    walletAddress: juror.address,
    commitmentHash,
  });
  assert.equal(prepRes.status, 200);
  const prep = await prepRes.json();
  assert.equal(prep.stakeMinor, DEFAULT_FIXED_STAKE_MINOR);
  const signedXdr = juror.signXdr(prep.xdr);
  const subRes = await http(`jury/cases/${caseId}/vote/submit`, juror, {
    walletAddress: juror.address,
    hash: prep.hash,
    signedXdr,
    choice,
    salt,
    commitmentHash,
  });
  assert.equal(subRes.status, 200);
  return subRes.json();
}

async function claimRewardViaHttp(caseId, juror) {
  const prepRes = await http(`jury/cases/${caseId}/claim/prepare`, juror, {
    walletAddress: juror.address,
  });
  assert.equal(prepRes.status, 200);
  const prep = await prepRes.json();
  const signedXdr = juror.signXdr(prep.xdr);
  const subRes = await http(`jury/cases/${caseId}/claim/submit`, juror, {
    walletAddress: juror.address,
    hash: prep.hash,
    signedXdr,
  });
  assert.equal(subRes.status, 200);
  return subRes.json();
}

suite("Decentralized 9-Juror Arbitration & Social Feed", () => {
  let prevDb;
  let prevInviteTtl;
  let prevVoteTtl;
  let prevPollMs;
  let seller;
  let buyer;
  let counterParty;
  let walletOnly;
  let jurors = [];
  let horizonOverrides = new Map();
  let mockContract;

  test.before(async () => {
    prevDb = process.env.VPAY_DB;
    prevInviteTtl = process.env.VPAY_JURY_INVITE_TTL;
    prevVoteTtl = process.env.VPAY_JURY_VOTE_TTL;
    prevPollMs = process.env.VPAY_SOROBAN_POLL_MS;
    await closeDb();
    delete process.env.DATABASE_URL;
    testDir = mkdtempSync(join(tmpdir(), "vpay-jury-test-"));
    process.env.VPAY_DB = join(testDir, "jury.sqlite");
    process.env.VPAY_JURY_INVITE_TTL = "900";
    process.env.VPAY_JURY_VOTE_TTL = "86400";
    process.env.VPAY_SOROBAN_POLL_MS = "0";

    mockContract = createMockJuryContract();
    setJuryContractProvider(async () => mockContract);
    setHorizonFetcher(async (address) =>
      horizonInfo(address, horizonOverrides.get(address) || {}),
    );

    walletOnly = await walletIdentity();
    counterParty = await createLinkedAccount("counter@vpay.test", "Đối tác Đối chứng");
    seller = await createLinkedAccount("seller-main@vpay.test", "Nguyễn Văn Bán");
    buyer = await createLinkedAccount("buyer-main@vpay.test", "Trần Thị Mua");

    // Seed 15 eligible ready jurors sequentially (zero DB pre-deposit required!)
    jurors = [];
    for (let i = 1; i <= 15; i++) {
      jurors.push(await makeEligibleReadyJuror(i, counterParty.address));
    }
  });

  test.after(async () => {
    resetHorizonFetcher();
    resetJuryContractProvider();
    resetStellarClients();
    await closeDb();
    if (prevDb === undefined) delete process.env.VPAY_DB;
    else process.env.VPAY_DB = prevDb;
    if (prevInviteTtl === undefined) delete process.env.VPAY_JURY_INVITE_TTL;
    else process.env.VPAY_JURY_INVITE_TTL = prevInviteTtl;
    if (prevVoteTtl === undefined) delete process.env.VPAY_JURY_VOTE_TTL;
    else process.env.VPAY_JURY_VOTE_TTL = prevVoteTtl;
    if (prevPollMs === undefined) delete process.env.VPAY_SOROBAN_POLL_MS;
    else process.env.VPAY_SOROBAN_POLL_MS = prevPollMs;
    rmSync(testDir, { recursive: true, force: true });
  });

  test("enforces KYC + real transaction history anti-Sybil eligibility and idempotent stake wallet", async () => {
    // Wallet-only user without email accountId is rejected with 403
    const walletRes = await http("jury/profile", walletOnly);
    assert.equal(walletRes.status, 403);

    // No KYC & no completed tx
    const noKyc = await createLinkedAccount("no-kyc@vpay.test", "Chưa KYC", { kycStatus: null });
    const profNoKyc = await (await http("jury/profile", noKyc)).json();
    assert.equal(profNoKyc.eligible, false);
    assert.equal(profNoKyc.kycStatus, "NOT_STARTED");
    assert.equal(profNoKyc.completedDealsCount, 0);
    assert.equal(profNoKyc.eligibilityReasons.length, 2);

    const toggleNoKyc = await http("jury/profile/ready", noKyc, { ready: true });
    assert.equal(toggleNoKyc.status, 403);

    // Verified KYC but 0 completed deals (Sybil resistance)
    const kycNoTx = await createLinkedAccount("kyc-notx@vpay.test", "KYC Không GD", {
      kycStatus: "VERIFIED",
    });
    const profKycNoTx = await (await http("jury/profile", kycNoTx)).json();
    assert.equal(profKycNoTx.eligible, false);
    assert.equal(profKycNoTx.kycStatus, "VERIFIED");
    assert.equal(profKycNoTx.completedDealsCount, 0);

    // After completing 1 deal -> eligible!
    await seedCompletedDeal(kycNoTx.address, counterParty.address);
    const profEligible = await (await http("jury/profile", kycNoTx)).json();
    assert.equal(profEligible.eligible, true);
    assert.equal(profEligible.completedDealsCount, 1);

    // Ready toggle works without needing DB pre-deposit
    const readyOn = await (await http("jury/profile/ready", kycNoTx, { ready: true })).json();
    assert.equal(readyOn.isReady, true);
    assert.equal(readyOn.fixedStakeMinor, "20000000");
    assert.equal(readyOn.availableStakeMinor, "0");

    // Idempotent deposit & withdraw (legacy balance endpoints remain functional)
    const depReq = "dep-idemp-" + secret().slice(0, 8);
    const d1 = await (
      await http("jury/stake/deposit", kycNoTx, { amountMinor: "200000000", requestId: depReq })
    ).json();
    assert.equal(d1.availableStakeMinor, "200000000");

    const d2 = await (
      await http("jury/stake/deposit", kycNoTx, { amountMinor: "200000000", requestId: depReq })
    ).json();
    assert.equal(d2.availableStakeMinor, "200000000");

    // RequestId reuse with different amount -> 409
    const dConflict = await http("jury/stake/deposit", kycNoTx, {
      amountMinor: "300000000",
      requestId: depReq,
    });
    assert.equal(dConflict.status, 409);

    const w1 = await (
      await http("jury/stake/withdraw", kycNoTx, {
        amountMinor: "50000000",
        requestId: "wd-" + secret().slice(0, 8),
      })
    ).json();
    assert.equal(w1.availableStakeMinor, "150000000");

    const overWd = await http("jury/stake/withdraw", kycNoTx, {
      amountMinor: "200000000",
      requestId: "wd-over-" + secret().slice(0, 8),
    });
    assert.equal(overWd.status, 409);

    // Turn off ready so test juror doesn't alter main pool unexpectedly
    await http("jury/profile/ready", kycNoTx, { ready: false });
  });

  test("escalates dispute with PII masking, CSPRNG 9-juror selection without DB pre-deposit, preflight checks, 9-0 on-chain vote stake & self-claim", async () => {
    // Give buyer & seller completed deals + ready to prove anti-conflict excludes them!
    await seedCompletedDeal(seller.address, counterParty.address);
    await seedCompletedDeal(buyer.address, counterParty.address);
    await http("jury/profile/ready", seller, { ready: true });
    await http("jury/profile/ready", buyer, { ready: true });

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
    assert.equal(created.status, "Juror_Selection");
    assert.equal(created.selectedCount, 9);
    assert.equal(created.committedCount, 0);
    assert.equal(created.winnerSide, null);
    assert.equal(created.buyerVotes, null);
    assert.equal(created.sellerVotes, null);

    // Verify PII masking in feed post
    assert.equal(created.redactedSummary.includes("0912345678"), false);
    assert.equal(created.redactedSummary.includes("buyer@example.com"), false);
    assert.equal(created.redactedSummary.includes("079095001234"), false);
    assert.equal(created.redactedSummary.includes("Nguyễn Huệ"), false);
    assert.equal(created.redactedSummary.includes("Nguyễn Văn Bán"), false);
    assert.equal(created.redactedSummary.includes(seller.address), false);

    // Anti-conflict: buyer & seller must NOT be assigned
    const assignedRows = await all(
      "SELECT juror_account_id FROM jury_assignments WHERE case_id=?",
      created.caseId,
    );
    assert.equal(assignedRows.length, 9);
    const assignedIds = new Set(assignedRows.map((r) => r.juror_account_id));
    assert.equal(assignedIds.has(buyer.id), false);
    assert.equal(assignedIds.has(seller.id), false);

    const assignedJurors = jurors.filter((j) => assignedIds.has(j.id));
    const unassignedJuror = jurors.find((j) => !assignedIds.has(j.id));
    assert.equal(assignedJurors.length, 9);
    assert.ok(unassignedJuror);

    // Anti-self-pick: unassigned juror cannot accept or open courtroom
    assert.equal((await http(`jury/invitations/${created.caseId}/accept`, unassignedJuror, {})).status, 403);
    assert.equal((await http(`jury/cases/${created.caseId}/courtroom`, unassignedJuror)).status, 403);

    // Community feed shows redacted post without live votes or dealId
    const commFeed = await (await http("jury/feed?tab=community", unassignedJuror)).json();
    const feedCard = commFeed.items.find((p) => p.caseId === created.caseId);
    assert.ok(feedCard);
    assert.equal(feedCard.winnerSide, undefined);
    assert.equal(feedCard.buyerVotes, undefined);
    assert.equal(feedCard.dealId, undefined);

    // Engage bookmark + helpful
    const eng1 = await (
      await http(`jury/feed/${feedCard.id}/engage`, unassignedJuror, { kind: "BOOKMARK" })
    ).json();
    assert.equal(eng1.bookmarkCount, 1);
    assert.deepEqual(eng1.myEngagements, ["BOOKMARK"]);

    // All 9 assigned jurors accept WITHOUT needing DB pre-deposit (stakeLockedMinor === "0")
    for (let i = 0; i < assignedJurors.length; i++) {
      const j = assignedJurors[i];
      const invs = await (await http("jury/invitations", j)).json();
      assert.ok(invs.items.some((x) => x.caseId === created.caseId));
      const acc = await (await http(`jury/invitations/${created.caseId}/accept`, j, {})).json();
      assert.equal(acc.assignmentStatus, "ACCEPTED");
      assert.equal(acc.stakeLockedMinor, "0");
      assert.equal(acc.fixedStakeMinor, "20000000");
      assert.equal(acc.status, i === 8 ? "Voting_Hidden" : "Juror_Selection");
    }

    // Enter Blind Courtroom & check evidence redaction metadata + watermark
    const court0 = await (await http(`jury/cases/${created.caseId}/courtroom`, assignedJurors[0])).json();
    assert.equal(court0.watermarkText, "CHỨNG CỨ MẬT - VPAY JURY");
    assert.equal(court0.evidence.length, 1);
    assert.ok(court0.evidence[0].redactionMeta.blurredRegions.length >= 1);
    assert.equal(court0.evidence[0].name.includes("0987654321"), false);
    assert.equal(court0.revealedOutcome, null);
    assert.equal(court0.claimStatus, "NONE");
    assert.equal(court0.fixedStakeMinor, "20000000");

    // Stream evidence bytes as assigned juror (200) vs unassigned juror (403)
    const evResp = await http(
      `jury/cases/${created.caseId}/evidence/${evidenceId}`,
      assignedJurors[0],
    );
    assert.equal(evResp.status, 200);
    assert.equal(
      (await http(`jury/cases/${created.caseId}/evidence/${evidenceId}`, unassignedJuror)).status,
      403,
    );

    // Preflight checks: missing trustline, insufficient USDC (< 2 USDC), insufficient XLM (< 0.1 XLM), then OK
    const j0 = assignedJurors[0];
    horizonOverrides.set(j0.address, { hasTrustline: false });
    const pfNoTrust = await (
      await http(`jury/cases/${created.caseId}/vote/preflight?walletAddress=${j0.address}`, j0)
    ).json();
    assert.equal(pfNoTrust.ok, false);
    assert.equal(pfNoTrust.errorCode, "TRUSTLINE_MISSING");

    horizonOverrides.set(j0.address, { usdcBalanceMinor: "19999999" });
    const pfLowUsdc = await (
      await http(`jury/cases/${created.caseId}/vote/preflight?walletAddress=${j0.address}`, j0)
    ).json();
    assert.equal(pfLowUsdc.ok, false);
    assert.equal(pfLowUsdc.errorCode, "INSUFFICIENT_USDC");

    horizonOverrides.set(j0.address, { spendableXlmStroops: "500000" });
    const pfLowXlm = await (
      await http(`jury/cases/${created.caseId}/vote/preflight?walletAddress=${j0.address}`, j0)
    ).json();
    assert.equal(pfLowXlm.ok, false);
    assert.equal(pfLowXlm.errorCode, "INSUFFICIENT_XLM_RESERVE_OR_FEE");

    horizonOverrides.delete(j0.address);
    const pfOk = await (
      await http(`jury/cases/${created.caseId}/vote/preflight?walletAddress=${j0.address}`, j0)
    ).json();
    assert.equal(pfOk.ok, true);
    assert.equal(pfOk.stakeMinor, "20000000");

    // 8 jurors stake 2 USDC & commit SELLER on-chain -> still Voting_Hidden, zero vote direction leak!
    for (let i = 0; i < 8; i++) {
      const cRes = await voteOnchainViaHttp(created.caseId, assignedJurors[i], "SELLER");
      assert.equal(cRes.caseStatus, "Voting_Hidden");
      assert.equal(cRes.autoTallied, false);
      assert.equal(cRes.stakeMinor, "20000000");
      assert.ok(/^[0-9a-f]{64}$/.test(cRes.stakeTxHash));
    }

    // Verify revealed_choice in DB is strictly NULL during Voting_Hidden, and stake_tx_hash/wallet_address persisted
    const hiddenRows = await all(
      "SELECT revealed_choice, stake_minor, stake_tx_hash, wallet_address FROM jury_votes_commit WHERE case_id=?",
      created.caseId,
    );
    assert.equal(hiddenRows.length, 8);
    assert.ok(hiddenRows.every((r) => r.revealed_choice === null));
    assert.ok(hiddenRows.every((r) => r.stake_minor === "20000000"));
    assert.ok(hiddenRows.every((r) => Boolean(r.stake_tx_hash && r.wallet_address)));

    // Buyer checks status: sees committedCount=8, NO winnerSide or vote split
    const midStatus = await (await http(`jury/cases/${created.caseId}/status`, buyer)).json();
    assert.equal(midStatus.status, "Voting_Hidden");
    assert.equal(midStatus.committedCount, 8);
    assert.equal(midStatus.winnerSide, null);
    assert.equal(midStatus.buyerVotes, null);
    assert.equal(midStatus.sellerVotes, null);

    // 9th juror stakes 2 USDC & commits SELLER -> auto-reveals & settles on-chain 9-0!
    const finalCommit = await voteOnchainViaHttp(created.caseId, assignedJurors[8], "SELLER");
    assert.equal(finalCommit.caseStatus, "Resolved");
    assert.equal(finalCommit.autoTallied, true);
    assert.ok(mockContract.settled.has(caseIdToHashHex(created.caseId)));

    // Verify 9-0 state: each juror has claimStatus='CLAIMABLE', claimableMinor='20000000', rep=115; then claims!
    for (const j of assignedJurors) {
      const courtAfter = await (await http(`jury/cases/${created.caseId}/courtroom`, j)).json();
      assert.equal(courtAfter.stakeMinor, "20000000");
      assert.ok(courtAfter.stakeTxHash);
      assert.equal(courtAfter.claimStatus, "CLAIMABLE");
      assert.equal(courtAfter.claimableMinor, "20000000");
      assert.equal(courtAfter.claimTxHash, null);
      assert.equal(courtAfter.voteWalletAddress, j.address);

      const claimRes = await claimRewardViaHttp(created.caseId, j);
      assert.equal(claimRes.claimStatus, "CLAIMED");
      assert.equal(claimRes.claimedMinor, "20000000");
      assert.ok(/^[0-9a-f]{64}$/.test(claimRes.claimTxHash));

      // Double-claim is rejected
      const dupClaim = await http(`jury/cases/${created.caseId}/claim/prepare`, j, {
        walletAddress: j.address,
      });
      assert.equal(dupClaim.status, 409);

      const prof = await (await http("jury/profile", j)).json();
      assert.equal(prof.lockedStakeMinor, "0");
      assert.equal(prof.totalEarnedMinor, "0");
      assert.equal(prof.reputationScore, 115);

      const hist = await (await http("jury/history", j)).json();
      const item = hist.items.find((x) => x.caseId === created.caseId);
      assert.equal(item.voteSplit, "9-0");
      assert.equal(item.isUnanimous, true);
      assert.equal(item.stakeMinor, "20000000");
      assert.equal(item.claimStatus, "CLAIMED");
      assert.equal(item.claimableMinor, "0");
      assert.equal(item.claimTxHash, claimRes.claimTxHash);
      assert.equal(item.voteWalletAddress, j.address);
      assert.equal(item.reputationDelta, 15);
    }

    // Settlement hook: Seller wins -> deal transitioned to Released
    const settledDeal = await deal(dealId);
    assert.equal(settledDeal.phase, "Released");
    assert.equal(settledDeal.buyer_share, "0");

    // Resolved tab exposes final case study
    const resolvedFeed = await (await http("jury/feed?tab=resolved", unassignedJuror)).json();
    const resolvedPost = resolvedFeed.items.find((x) => x.caseId === created.caseId);
    assert.equal(resolvedPost.winnerSide, "SELLER");
    assert.equal(resolvedPost.sellerVotes, 9);
    assert.equal(resolvedPost.buyerVotes, 0);

    // Clean ready state for buyer/seller so they don't participate in subsequent pool tests
    await http("jury/profile/ready", seller, { ready: false });
    await http("jury/profile/ready", buyer, { ready: false });
  });

  test("handles 6-3 on-chain split vote with minority 2 USDC slashing distributed to majority + self-claim + Buyer Pending_Return", async () => {
    const { dealId } = await seedDisputedDeal(seller, buyer, {
      title: "Đồng hồ cơ Thụy Sĩ bị trầy xước",
      amount: "200000000",
    });

    const created = await (
      await http("jury/cases", buyer, {
        dealId,
        reason: "Mặt kính trầy sâu",
        summary: "Không đúng tình trạng mới 99% như cam kết",
        requestId: "case-split-" + secret().slice(0, 8),
      })
    ).json();

    const assignedRows = await all(
      "SELECT juror_account_id FROM jury_assignments WHERE case_id=?",
      created.caseId,
    );
    const assignedIds = new Set(assignedRows.map((r) => r.juror_account_id));
    const panel = jurors.filter((j) => assignedIds.has(j.id));

    for (const j of panel) {
      await http(`jury/invitations/${created.caseId}/accept`, j, {});
    }

    const beforeRep = new Map();
    const beforeEarned = new Map();
    for (const j of panel) {
      const p = await (await http("jury/profile", j)).json();
      beforeRep.set(j.id, p.reputationScore);
      beforeEarned.set(j.id, BigInt(p.totalEarnedMinor));
    }

    // 6 jurors stake 2 USDC & vote BUYER (majority); 3 jurors stake 2 USDC & vote SELLER (minority)
    for (let i = 0; i < 6; i++) {
      await voteOnchainViaHttp(created.caseId, panel[i], "BUYER");
    }
    for (let i = 6; i < 9; i++) {
      const res = await voteOnchainViaHttp(created.caseId, panel[i], "SELLER");
      if (i === 8) assert.equal(res.caseStatus, "Resolved");
    }

    // Math check:
    // 3 losers * 20_000_000n (2 USDC) = 60_000_000n loser pool
    // 6 winners each get 20_000_000n stake + (60_000_000n / 6n = 10_000_000n) reward = 30_000_000n (3 USDC) claimable!
    for (let i = 0; i < 6; i++) {
      const j = panel[i];
      const court = await (await http(`jury/cases/${created.caseId}/courtroom`, j)).json();
      assert.equal(court.claimStatus, "CLAIMABLE");
      assert.equal(court.claimableMinor, "30000000");

      const claimRes = await claimRewardViaHttp(created.caseId, j);
      assert.equal(claimRes.claimStatus, "CLAIMED");
      assert.equal(claimRes.claimedMinor, "30000000");
      assert.equal(claimRes.rewardMinor, "10000000");

      const prof = await (await http("jury/profile", j)).json();
      assert.equal(BigInt(prof.totalEarnedMinor), beforeEarned.get(j.id) + 10_000_000n);
      assert.equal(prof.reputationScore, beforeRep.get(j.id) + 10);
    }

    // 3 minority jurors are SLASHED (lose 2 USDC stake, -15 rep, cannot claim)
    for (let i = 6; i < 9; i++) {
      const j = panel[i];
      const prof = await (await http("jury/profile", j)).json();
      assert.equal(BigInt(prof.totalSlashedMinor) >= 20_000_000n, true);
      assert.equal(prof.reputationScore, Math.max(0, beforeRep.get(j.id) - 15));

      const loserClaim = await http(`jury/cases/${created.caseId}/claim/prepare`, j, {
        walletAddress: j.address,
      });
      assert.equal(loserClaim.status, 409);

      const hist = await (await http("jury/history", j)).json();
      const item = hist.items.find((x) => x.caseId === created.caseId);
      assert.equal(item.claimStatus, "SLASHED");
      assert.equal(item.slashedMinor, "20000000");
      assert.equal(item.claimableMinor, "0");
    }

    // Settlement hook: Buyer wins on Disputed -> Pending_Return (deals.phase = 'ReturnRequired')
    const updatedDeal = await deal(dealId);
    assert.equal(updatedDeal.phase, "ReturnRequired");
    assert.equal(updatedDeal.buyer_share, "200000000");
    assert.ok(updatedDeal.deadline > now());
  });

  test("handles invitation decline, invite TTL expiry, and voting timeout reassignment with access revocation and legacy manual reveal compatibility", async () => {
    const { dealId, evidenceId } = await seedDisputedDeal(seller, buyer, {
      title: "Tai nghe Sony XM5 — Kiểm tra timeout",
      contract: "C_ONCHAIN_MOCK_CONTRACT_123",
    });

    const created = await (
      await http("jury/cases", buyer, {
        dealId,
        reason: "Hàng bị rè một bên tai",
        summary: "Không hoạt động đúng mô tả",
        evidenceIds: [evidenceId],
        requestId: "case-timeout-" + secret().slice(0, 8),
      })
    ).json();

    const initialAssigns = await all(
      "SELECT juror_account_id FROM jury_assignments WHERE case_id=?",
      created.caseId,
    );
    const initialSet = new Set(initialAssigns.map((r) => r.juror_account_id));
    const initialJurors = jurors.filter((j) => initialSet.has(j.id));

    // 1. Juror 0 declines -> immediate replacement drawn
    const decRes = await (
      await http(`jury/invitations/${created.caseId}/decline`, initialJurors[0], {})
    ).json();
    assert.equal(decRes.assignmentStatus, "DECLINED");
    assert.equal(decRes.replacementSelected, 1);

    // 2. Expire Juror 1's invitation TTL -> tick() marks EXPIRED & draws replacement
    await run(
      "UPDATE jury_assignments SET invite_expires_at=? WHERE case_id=? AND juror_account_id=?",
      now() - 10,
      created.caseId,
      initialJurors[1].id,
    );
    await tick();

    const expiredRow = await one(
      "SELECT status, access_revoked_at FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      created.caseId,
      initialJurors[1].id,
    );
    assert.equal(expiredRow.status, "EXPIRED");
    assert.ok(expiredRow.access_revoked_at > 0);

    // Accept all 9 currently INVITED jurors
    const round1Active = await all(
      "SELECT juror_account_id FROM jury_assignments WHERE case_id=? AND status='INVITED'",
      created.caseId,
    );
    assert.equal(round1Active.length, 9);
    const activePanel = jurors.filter((j) =>
      round1Active.some((r) => r.juror_account_id === j.id),
    );
    for (const j of activePanel) {
      await http(`jury/invitations/${created.caseId}/accept`, j, {});
    }

    const statusVoting = await (await http(`jury/cases/${created.caseId}/status`, buyer)).json();
    assert.equal(statusVoting.status, "Voting_Hidden");

    // 3. First 8 stake & vote BUYER on-chain; 9th juror (activePanel[8]) does NOT vote and voting_deadline expires
    for (let i = 0; i < 8; i++) {
      await voteOnchainViaHttp(created.caseId, activePanel[i], "BUYER");
    }
    const noShowJuror = activePanel[8];
    const noShowProfBefore = await (await http("jury/profile", noShowJuror)).json();

    await run("UPDATE jury_cases SET voting_deadline=? WHERE id=?", now() - 10, created.caseId);
    await tick();

    // No-show juror is TIMED_OUT, stake_status='SLASHED', evidence/preflight access revoked (403)
    const noShowAssign = await one(
      "SELECT status, stake_status, access_revoked_at FROM jury_assignments WHERE case_id=? AND juror_account_id=?",
      created.caseId,
      noShowJuror.id,
    );
    assert.equal(noShowAssign.status, "TIMED_OUT");
    assert.equal(noShowAssign.stake_status, "SLASHED");
    assert.ok(noShowAssign.access_revoked_at > 0);
    assert.equal((await http(`jury/cases/${created.caseId}/courtroom`, noShowJuror)).status, 403);
    assert.equal(
      (await http(`jury/cases/${created.caseId}/vote/preflight`, noShowJuror)).status,
      403,
    );
    assert.equal(
      (await http(`jury/cases/${created.caseId}/evidence/${evidenceId}`, noShowJuror)).status,
      403,
    );

    const noShowProfAfter = await (await http("jury/profile", noShowJuror)).json();
    assert.equal(noShowProfAfter.reputationScore, Math.max(0, noShowProfBefore.reputationScore - 20));

    // Replacement juror was invited! Find them, accept, and vote BUYER on-chain -> resolves 9-0!
    const replacementRow = await one(
      "SELECT juror_account_id FROM jury_assignments WHERE case_id=? AND status='INVITED'",
      created.caseId,
    );
    assert.ok(replacementRow);
    const replacementJuror = jurors.find((j) => j.id === replacementRow.juror_account_id);
    assert.ok(replacementJuror);

    await http(`jury/invitations/${created.caseId}/accept`, replacementJuror, {});
    const finalRes = await voteOnchainViaHttp(created.caseId, replacementJuror, "BUYER");
    assert.equal(finalRes.caseStatus, "Resolved");

    // Verify on-chain deal kept PENDING_ONCHAIN_EXECUTION settlement status
    const resolvedCase = await one("SELECT * FROM jury_cases WHERE id=?", created.caseId);
    assert.equal(resolvedCase.winner_side, "BUYER");
    assert.equal(resolvedCase.settlement_action, "PENDING_RETURN");
    assert.equal(resolvedCase.settlement_status, "PENDING_ONCHAIN_EXECUTION");

    const repHistory = await (await http("jury/history", replacementJuror)).json();
    const repItem = repHistory.items.find((x) => x.caseId === created.caseId);
    assert.equal(repItem.claimStatus, "CLAIMABLE");
    assert.equal(repItem.claimableMinor, "20000000");
  });

  test("ReturnDisputed buyer win triggers REFUND_TO_BUYER, feed assigned/search/engagement, and reassign>=3 quorum tally", async () => {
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
    assert.equal(created.status, "Juror_Selection");

    const assignedRows = await all(
      "SELECT juror_account_id FROM jury_assignments WHERE case_id=?",
      created.caseId,
    );
    const assignedIds = new Set(assignedRows.map((r) => r.juror_account_id));
    const panel = jurors.filter((j) => assignedIds.has(j.id));
    assert.equal(panel.length, 9);

    // Assigned tab lists the invitation, and search filters properly
    const assignedFeed = await (
      await http("jury/feed?tab=assigned&q=Mirrorless", panel[0])
    ).json();
    assert.equal(assignedFeed.items.length, 1);
    assert.equal(assignedFeed.items[0].myAssignmentStatus, "INVITED");

    // HELPFUL and FOLLOW engagement toggles on community feed
    const commFeed = await (await http("jury/feed?tab=community&q=Mirrorless", buyer)).json();
    assert.equal(commFeed.items.length, 1);
    const post = commFeed.items[0];
    const helpRes = await (
      await http(`jury/feed/${post.id}/engage`, buyer, { kind: "HELPFUL" })
    ).json();
    assert.equal(helpRes.helpfulCount, 1);
    const followRes = await (
      await http(`jury/feed/${post.id}/engage`, buyer, { kind: "FOLLOW" })
    ).json();
    assert.equal(followRes.followCount, 1);
    assert.deepEqual(followRes.myEngagements.sort(), ["FOLLOW", "HELPFUL"]);

    // Accept all 9, vote 6 BUYER on-chain, simulate reassign_count = 2 -> 3rd timeout triggers quorum tally!
    for (const j of panel) {
      await http(`jury/invitations/${created.caseId}/accept`, j, {});
    }
    for (let i = 0; i < 6; i++) {
      await voteOnchainViaHttp(created.caseId, panel[i], "BUYER");
    }
    await run(
      "UPDATE jury_cases SET reassign_count=2, voting_deadline=? WHERE id=?",
      now() - 10,
      created.caseId,
    );
    await tick();

    const finalStatus = await (await http(`jury/cases/${created.caseId}/status`, buyer)).json();
    assert.equal(finalStatus.status, "Resolved");
    assert.equal(finalStatus.winnerSide, "BUYER");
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
    assert.equal(res.text.includes("079098001122"), false);
    assert.equal(res.text.includes("test.user@vpay.vn"), false);
    assert.equal(res.text.includes("Trần Văn A"), false);
    assert.ok(res.piiMaskedCount >= 5);

    // 65-byte SHA-256 preimage verification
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

  test("juryContract() verifies on-ledger config, prepares stake_vote with coordinator auth, reveal_and_settle alphabetical ScMap, claim, and claimable", async (t) => {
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
          let retval = sdk.xdr.ScVal.scvVoid();
          if (fnName === "stake_vote") {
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
                    functionName: "stake_vote",
                    args: fnArgs,
                  }),
                ),
                subInvocations: [],
              }),
            });
            auth = [coordAuth.toXDR("base64")];
          } else if (fnName === "reveal_and_settle") {
            lastRevealTxXdr = body.params.transaction;
          } else if (fnName === "claimable") {
            retval = sdk.nativeToScVal(30_000_000n, { type: "i128" });
          } else if (fnName === "claim") {
            retval = sdk.nativeToScVal(30_000_000n, { type: "i128" });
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

    // 1. stake_vote prepares unsigned tx with coordinator auth entry signed
    const stakePrep = await client.prepare(caseIdHex, jurorKp.publicKey(), "stake_vote", {
      juror: jurorKp.publicKey(),
      amount: "20000000",
      commitment,
    });
    assert.equal(stakePrep.signed, null);
    const stakeTx = sdk.TransactionBuilder.fromXDR(stakePrep.xdr, networkPassphrase());
    stakeTx.sign(jurorKp);
    client.verify(stakeTx.toXDR(), { actor: jurorKp.publicKey(), hash: stakePrep.hash });

    // Wrong signer fails verify()
    const badTx = sdk.TransactionBuilder.fromXDR(stakePrep.xdr, networkPassphrase());
    badTx.sign(adminKp);
    assert.throws(
      () => client.verify(badTx.toXDR(), { actor: jurorKp.publicKey(), hash: stakePrep.hash }),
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

    // 3. claim & claimable
    const claimPrep = await client.prepare(caseIdHex, jurorKp.publicKey(), "claim", {
      juror: jurorKp.publicKey(),
    });
    assert.equal(claimPrep.signed, null);
    assert.equal(await client.claimable(caseIdHex, jurorKp.publicKey()), "30000000");
  });
});
