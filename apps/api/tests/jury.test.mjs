import test, { suite } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign } from "node:crypto";
import { digest, now, secret } from "../lib/common.mjs";
import { challenge, login } from "../lib/accounts.mjs";
import { all, closeDb, one, run } from "../lib/db.mjs";
import { accept, create, deal, preview } from "../lib/deals.mjs";
import { handle } from "../lib/http.mjs";
import { redactPii } from "../lib/jury.mjs";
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
  return { address, signChallenge };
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

async function makeEligibleReadyJuror(index, counterPartyAddr, stakeMinor = "150000000") {
  const juror = await createLinkedAccount(
    `juror-${index}-${secret().slice(0, 6)}@vpay.test`,
    `Thẩm phán ${index}`,
    { kycStatus: "VERIFIED" },
  );
  await seedCompletedDeal(juror.address, counterPartyAddr);

  const readyRes = await http("jury/profile/ready", juror, { ready: true });
  assert.equal(readyRes.status, 200);
  const depRes = await http("jury/stake/deposit", juror, {
    amountMinor: stakeMinor,
    requestId: "dep-" + secret().slice(0, 12),
  });
  assert.equal(depRes.status, 200);
  return juror;
}

suite("Decentralized 9-Juror Arbitration & Social Feed", () => {
  let prevDb;
  let prevInviteTtl;
  let prevVoteTtl;
  let seller;
  let buyer;
  let counterParty;
  let walletOnly;
  let jurors = [];

  test.before(async () => {
    prevDb = process.env.VPAY_DB;
    prevInviteTtl = process.env.VPAY_JURY_INVITE_TTL;
    prevVoteTtl = process.env.VPAY_JURY_VOTE_TTL;
    await closeDb();
    delete process.env.DATABASE_URL;
    testDir = mkdtempSync(join(tmpdir(), "vpay-jury-test-"));
    process.env.VPAY_DB = join(testDir, "jury.sqlite");
    process.env.VPAY_JURY_INVITE_TTL = "900";
    process.env.VPAY_JURY_VOTE_TTL = "86400";

    walletOnly = await walletIdentity();
    counterParty = await createLinkedAccount("counter@vpay.test", "Đối tác Đối chứng");
    seller = await createLinkedAccount("seller-main@vpay.test", "Nguyễn Văn Bán");
    buyer = await createLinkedAccount("buyer-main@vpay.test", "Trần Thị Mua");

    // Seed 15 eligible ready jurors sequentially (respecting scrypt concurrency guard)
    jurors = [];
    for (let i = 1; i <= 15; i++) {
      jurors.push(await makeEligibleReadyJuror(i, counterParty.address));
    }
  });

  test.after(async () => {
    await closeDb();
    if (prevDb === undefined) delete process.env.VPAY_DB;
    else process.env.VPAY_DB = prevDb;
    if (prevInviteTtl === undefined) delete process.env.VPAY_JURY_INVITE_TTL;
    else process.env.VPAY_JURY_INVITE_TTL = prevInviteTtl;
    if (prevVoteTtl === undefined) delete process.env.VPAY_JURY_VOTE_TTL;
    else process.env.VPAY_JURY_VOTE_TTL = prevVoteTtl;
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

    // Ready toggle works
    const readyOn = await (await http("jury/profile/ready", kycNoTx, { ready: true })).json();
    assert.equal(readyOn.isReady, true);

    // Idempotent deposit & withdraw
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

  test("escalates dispute with PII masking, CSPRNG 9-juror selection, anti-self-pick, and 9-0 consensus reward + release", async () => {
    // Also give buyer & seller completed deals + ready + stake to prove anti-conflict excludes them!
    await seedCompletedDeal(seller.address, counterParty.address);
    await seedCompletedDeal(buyer.address, counterParty.address);
    await http("jury/profile/ready", seller, { ready: true });
    await http("jury/stake/deposit", seller, { amountMinor: "200000000", requestId: secret().slice(0, 12) });
    await http("jury/profile/ready", buyer, { ready: true });
    await http("jury/stake/deposit", buyer, { amountMinor: "200000000", requestId: secret().slice(0, 12) });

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

    // All 9 assigned jurors check invitations & accept (locking 100_000_000 minor each)
    for (let i = 0; i < assignedJurors.length; i++) {
      const j = assignedJurors[i];
      const invs = await (await http("jury/invitations", j)).json();
      assert.ok(invs.items.some((x) => x.caseId === created.caseId));
      const acc = await (await http(`jury/invitations/${created.caseId}/accept`, j, {})).json();
      assert.equal(acc.assignmentStatus, "ACCEPTED");
      assert.equal(acc.stakeLockedMinor, "100000000");
      assert.equal(acc.status, i === 8 ? "Voting_Hidden" : "Juror_Selection");
    }

    // Cannot withdraw locked stake
    const j0Profile = await (await http("jury/profile", assignedJurors[0])).json();
    assert.equal(j0Profile.lockedStakeMinor, "100000000");
    assert.equal(j0Profile.availableStakeMinor, "50000000");
    assert.equal(
      (
        await http("jury/stake/withdraw", assignedJurors[0], {
          amountMinor: "100000000",
          requestId: "locked-wd-" + secret().slice(0, 6),
        })
      ).status,
      409,
    );

    // Enter Blind Courtroom & check evidence redaction metadata + watermark
    const court0 = await (await http(`jury/cases/${created.caseId}/courtroom`, assignedJurors[0])).json();
    assert.equal(court0.watermarkText, "CHỨNG CỨ MẬT - VPAY JURY");
    assert.equal(court0.evidence.length, 1);
    assert.ok(court0.evidence[0].redactionMeta.blurredRegions.length >= 1);
    assert.equal(court0.evidence[0].name.includes("0987654321"), false);
    assert.equal(court0.revealedOutcome, null);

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

    // 8 jurors commit SELLER votes -> still Voting_Hidden, zero vote direction leak!
    for (let i = 0; i < 8; i++) {
      const j = assignedJurors[i];
      const salt = "salt-" + i + "-" + secret().slice(0, 8);
      const commitmentHash = digest(`${created.caseId}:${j.id}:SELLER:${salt}`);
      const cRes = await (
        await http(`jury/cases/${created.caseId}/commit-vote`, j, {
          commitmentHash,
          choice: "SELLER",
          salt,
        })
      ).json();
      assert.equal(cRes.caseStatus, "Voting_Hidden");
      assert.equal(cRes.autoTallied, false);
    }

    // Verify revealed_choice in DB is strictly NULL during Voting_Hidden
    const hiddenRows = await all(
      "SELECT revealed_choice FROM jury_votes_commit WHERE case_id=?",
      created.caseId,
    );
    assert.equal(hiddenRows.length, 8);
    assert.ok(hiddenRows.every((r) => r.revealed_choice === null));

    // Buyer checks status: sees committedCount=8, NO winnerSide or vote split
    const midStatus = await (await http(`jury/cases/${created.caseId}/status`, buyer)).json();
    assert.equal(midStatus.status, "Voting_Hidden");
    assert.equal(midStatus.committedCount, 8);
    assert.equal(midStatus.winnerSide, null);
    assert.equal(midStatus.buyerVotes, null);
    assert.equal(midStatus.sellerVotes, null);

    // 9th juror commits SELLER -> auto-reveals & resolves 9-0!
    const j8 = assignedJurors[8];
    const salt8 = "salt-8-" + secret().slice(0, 8);
    const hash8 = digest(`${created.caseId}:${j8.id}:SELLER:${salt8}`);
    const finalCommit = await (
      await http(`jury/cases/${created.caseId}/commit-vote`, j8, {
        commitmentHash: hash8,
        choice: "SELLER",
        salt: salt8,
      })
    ).json();
    assert.equal(finalCommit.caseStatus, "Resolved");
    assert.equal(finalCommit.autoTallied, true);

    // Verify 9-0 financial math: 45_000_000 / 9 = 5_000_000 each + stake unlocked + rep 115
    for (const j of assignedJurors) {
      const prof = await (await http("jury/profile", j)).json();
      assert.equal(prof.lockedStakeMinor, "0");
      assert.equal(prof.availableStakeMinor, "155000000"); // 150M + 5M guaranteed reward
      assert.equal(prof.totalEarnedMinor, "5000000");
      assert.equal(prof.reputationScore, 115);

      const hist = await (await http("jury/history", j)).json();
      const item = hist.items.find((x) => x.caseId === created.caseId);
      assert.equal(item.voteSplit, "9-0");
      assert.equal(item.isUnanimous, true);
      assert.equal(item.baseRewardMinor, "5000000");
      assert.equal(item.slashingBonusMinor, "0");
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

  test("handles 7-2 split vote with minority slashing distributed to majority and Buyer Pending_Return settlement hook", async () => {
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

    // Snapshot balances before voting resolution
    const beforeAvail = new Map();
    const beforeRep = new Map();
    for (const j of panel) {
      const p = await (await http("jury/profile", j)).json();
      beforeAvail.set(j.id, BigInt(p.availableStakeMinor));
      beforeRep.set(j.id, p.reputationScore);
    }

    // First 6 jurors commit BUYER (auto-seal), 7th juror uses manual hash-only commit!
    for (let i = 0; i < 6; i++) {
      const j = panel[i];
      const salt = "s-" + i;
      await http(`jury/cases/${created.caseId}/commit-vote`, j, {
        commitmentHash: digest(`${created.caseId}:${j.id}:BUYER:${salt}`),
        choice: "BUYER",
        salt,
      });
    }
    const manualSalt = "manual-secret-salt";
    const manualHash = digest(`${created.caseId}:${panel[6].id}:BUYER:${manualSalt}`);
    await http(`jury/cases/${created.caseId}/commit-vote`, panel[6], {
      commitmentHash: manualHash,
    });

    // Last 2 jurors commit SELLER (minority) -> triggers Tallying (awaiting manual reveal)
    for (let i = 7; i < 9; i++) {
      const j = panel[i];
      const salt = "s-" + i;
      const res = await (
        await http(`jury/cases/${created.caseId}/commit-vote`, j, {
          commitmentHash: digest(`${created.caseId}:${j.id}:SELLER:${salt}`),
          choice: "SELLER",
          salt,
        })
      ).json();
      if (i === 8) assert.equal(res.caseStatus, "Tallying");
    }

    // Wrong salt on manual reveal -> 400
    assert.equal(
      (
        await http(`jury/cases/${created.caseId}/reveal`, panel[6], {
          choice: "BUYER",
          salt: "wrong-salt",
        })
      ).status,
      400,
    );

    // Valid manual reveal resolves 7-2 BUYER!
    const revRes = await (
      await http(`jury/cases/${created.caseId}/reveal`, panel[6], {
        choice: "BUYER",
        salt: manualSalt,
      })
    ).json();
    assert.equal(revRes.status, "Resolved");
    assert.equal(revRes.winnerSide, "BUYER");

    // Math check:
    // Reward pool = 45_000_000n (fee) + 2 * 100_000_000n (minority slashed) = 245_000_000n
    // 7 majority jurors each earn 245_000_000n / 7n = 35_000_000n (+100M unlocked = +135M available)
    for (let i = 0; i < 7; i++) {
      const j = panel[i];
      const prof = await (await http("jury/profile", j)).json();
      assert.equal(BigInt(prof.availableStakeMinor), beforeAvail.get(j.id) + 135_000_000n);
      assert.equal(prof.reputationScore, beforeRep.get(j.id) + 10);
    }
    // 2 minority jurors lose 100M stake & -15 rep
    for (let i = 7; i < 9; i++) {
      const j = panel[i];
      const prof = await (await http("jury/profile", j)).json();
      assert.equal(BigInt(prof.availableStakeMinor), beforeAvail.get(j.id));
      assert.equal(BigInt(prof.totalSlashedMinor) >= 100_000_000n, true);
      assert.equal(prof.reputationScore, Math.max(0, beforeRep.get(j.id) - 15));
    }

    // Settlement hook: Buyer wins on Disputed -> Pending_Return (deals.phase = 'ReturnRequired')
    const updatedDeal = await deal(dealId);
    assert.equal(updatedDeal.phase, "ReturnRequired");
    assert.equal(updatedDeal.buyer_share, "200000000");
    assert.ok(updatedDeal.deadline > now());
  });

  test("handles invitation decline, invite TTL expiry, and voting timeout reassignment with access revocation and slashing", async () => {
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

    // 3. First 8 commit BUYER; 9th juror (activePanel[8]) does NOT commit and voting_deadline expires
    for (let i = 0; i < 8; i++) {
      const j = activePanel[i];
      const salt = "to-s-" + i;
      await http(`jury/cases/${created.caseId}/commit-vote`, j, {
        commitmentHash: digest(`${created.caseId}:${j.id}:BUYER:${salt}`),
        choice: "BUYER",
        salt,
      });
    }
    const noShowJuror = activePanel[8];
    const noShowProfBefore = await (await http("jury/profile", noShowJuror)).json();

    await run("UPDATE jury_cases SET voting_deadline=? WHERE id=?", now() - 10, created.caseId);
    await tick();

    // No-show juror is TIMED_OUT, stake slashed, evidence access revoked (403)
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
      (await http(`jury/cases/${created.caseId}/evidence/${evidenceId}`, noShowJuror)).status,
      403,
    );

    const noShowProfAfter = await (await http("jury/profile", noShowJuror)).json();
    assert.equal(noShowProfAfter.reputationScore, Math.max(0, noShowProfBefore.reputationScore - 20));
    assert.equal(
      BigInt(noShowProfAfter.totalSlashedMinor),
      BigInt(noShowProfBefore.totalSlashedMinor) + 100_000_000n,
    );

    // Replacement juror was invited! Find them, accept, and commit BUYER -> resolves with slashed_pool_minor distributed!
    const replacementRow = await one(
      "SELECT juror_account_id FROM jury_assignments WHERE case_id=? AND status='INVITED'",
      created.caseId,
    );
    assert.ok(replacementRow);
    const replacementJuror = jurors.find((j) => j.id === replacementRow.juror_account_id);
    assert.ok(replacementJuror);

    await http(`jury/invitations/${created.caseId}/accept`, replacementJuror, {});
    const repSalt = "rep-salt";
    const finalRes = await (
      await http(`jury/cases/${created.caseId}/commit-vote`, replacementJuror, {
        commitmentHash: digest(`${created.caseId}:${replacementJuror.id}:BUYER:${repSalt}`),
        choice: "BUYER",
        salt: repSalt,
      })
    ).json();
    assert.equal(finalRes.caseStatus, "Resolved");

    // Verify on-chain deal kept PENDING_ONCHAIN_EXECUTION settlement status
    const resolvedCase = await one("SELECT * FROM jury_cases WHERE id=?", created.caseId);
    assert.equal(resolvedCase.winner_side, "BUYER");
    assert.equal(resolvedCase.settlement_action, "PENDING_RETURN");
    assert.equal(resolvedCase.settlement_status, "PENDING_ONCHAIN_EXECUTION");
    // Slashed 100M from no-show + 45M fee = 145M distributed across 9 majority jurors -> 16_111_111n each (+1n remainder to first)
    const repHistory = await (await http("jury/history", replacementJuror)).json();
    const repItem = repHistory.items.find((x) => x.caseId === created.caseId);
    assert.equal(BigInt(repItem.totalEarnedMinor) >= 16_111_111n, true);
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

    // Accept all 9, commit 6 BUYER votes, simulate reassign_count = 2 -> 3rd timeout triggers quorum tally!
    for (const j of panel) {
      await http(`jury/invitations/${created.caseId}/accept`, j, {});
    }
    for (let i = 0; i < 6; i++) {
      const j = panel[i];
      const salt = "ret-s-" + i;
      await http(`jury/cases/${created.caseId}/commit-vote`, j, {
        commitmentHash: digest(`${created.caseId}:${j.id}:BUYER:${salt}`),
        choice: "BUYER",
        salt,
      });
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

  test("redactPii unit check masks Vietnamese phones, emails, CCCD, addresses, wallets, and names", () => {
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
  });
});
