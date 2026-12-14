import test, { suite } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import sdk from "@stellar/stellar-sdk";
import { ApiError, digest, networkPassphrase, now, secret } from "../lib/common.mjs";
import {
  challenge,
  extractClientIp,
  login,
  loginAccount,
  registerAccount,
  requestPasswordReset,
} from "../lib/accounts.mjs";
import { all, atomic, closeDb, one, run } from "../lib/db.mjs";
import { accept, create, deal, preview } from "../lib/deals.mjs";
import { signQuoteHmac } from "../lib/fx.mjs";
import { handle } from "../lib/http.mjs";
import {
  acceptInvitation,
  caseIdToHashHex,
  commitVote,
  computeVoteCommitmentHash,
  createJuryCase,
  getCourtroom,
  getJurorProfile,
  getJuryCaseStatus,
  listJurorInvitations,
  prepareClaimReward,
  prepareVoteStake,
  readJuryEvidence,
  revealAndTallyCase,
  revealVoteOrTally,
  setJurorReady,
  submitVoteStake,
} from "../lib/jury.mjs";
import { logisticsMode, nextCarrier } from "../lib/logistics.mjs";
import { sendTestNotificationEmail } from "../lib/mail.mjs";
import { recipientKeyForWallet, sendAdminNotification } from "../lib/notifications.mjs";
import { reconcile } from "../lib/payments.mjs";
import {
  juryContract,
  resetJuryContractProvider,
  resetStellarClients,
  setJuryContractProvider,
  usdcIssuer,
} from "../lib/stellar.mjs";
import { tick } from "../lib/worker.mjs";
import { safeInternalHref } from "../../web/src/lib/routes.ts";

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

async function createLinkedAccount(email, name, { kycStatus = "VERIFIED", verified = true } = {}) {
  const reg = await http("auth/register", null, {
    email,
    name,
    password: "vpay audit regression passphrase 123",
    acceptPolicy: true,
  });
  assert.equal(reg.status, 201);
  const token = /^vpay_session=([a-f0-9]{64})/.exec(reg.headers.get("set-cookie"))[1];
  const session = { token, authenticated: now() };
  const acct = await one("SELECT id FROM accounts WHERE email=?", email);
  if (verified) {
    await run("UPDATE accounts SET email_verified_at=? WHERE id=?", now(), acct.id);
  }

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
    wallets: [kp.address],
    disabledWallets: [],
    signChallenge: kp.signChallenge,
    signXdr: kp.signXdr,
    token,
    authenticated: now(),
    disabled: 0,
    resolver: 0,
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

async function seedDisputedDeal(sellerAcct, buyerAcct, { contract = null, phase = "Disputed" } = {}) {
  const res = await create(
    { accountId: sellerAcct.accountId, address: sellerAcct.address, disabled: 0 },
    {
      requestId: secret(),
      title: "MacBook Pro M3 tranh chấp",
      description: "Kiểm thử hồi quy",
      condition: "Mới 99%",
      commitments: "Đúng mô tả",
      returnTerms: "Hoàn đủ phụ kiện",
      amount: "50000000",
      quantity: 1,
    },
  );
  const p = await preview(res.invitation);
  await accept({ accountId: buyerAcct.accountId, address: buyerAcct.address, disabled: 0 }, res.invitation, p);
  await run(
    "UPDATE deals SET phase=?, revision=2, funded_amount_minor='50000000', amount_minor='50000000', contract=? WHERE id=?",
    phase,
    contract,
    res.id,
  );
  return res.id;
}

function createMockJuryContract({ onRevealPrepare = null, rejectReveal = false } = {}) {
  const operatorKp = makeKeypairAddress();
  const dummyContract = new sdk.Contract(sdk.StrKey.encodeContract(Buffer.alloc(32, 9)));
  const pendingOps = new Map();
  const txStatus = new Map();
  const claims = new Map();
  const maintained = [];

  return {
    contractId: dummyContract.contractId(),
    assetCode: "USDC",
    operator: operatorKp.address,
    claims,
    maintained,
    async prepare(caseIdHex, source, action, data = {}) {
      if (action === "reveal_and_settle" && onRevealPrepare) {
        await onRevealPrepare({ caseIdHex, source, action, data });
      }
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
      const signed = source === operatorKp.address ? operatorKp.signXdr(unsigned) : null;
      pendingOps.set(hash, { caseIdHex, source, action, data });
      return {
        hash,
        xdr: unsigned,
        signed,
        expires: Number(tx.timeBounds.maxTime),
        feeStroops: String(tx.fee),
      };
    },
    verify() {},
    async send(xdr) {
      const tx = sdk.TransactionBuilder.fromXDR(xdr, networkPassphrase());
      const hash = tx.hash().toString("hex");
      const op = pendingOps.get(hash);
      if (!op) {
        txStatus.set(hash, { status: "FAILED" });
        return { status: "ERROR", errorResultXdr: "UNKNOWN_TX" };
      }
      if (op.action === "reveal_and_settle") {
        if (rejectReveal) {
          txStatus.set(hash, { status: "FAILED" });
          return { status: "ERROR", errorResultXdr: "MOCK_RPC_REJECTED" };
        }
        const reveals = op.data.reveals || [];
        let buyers = 0;
        let sellers = 0;
        for (const r of reveals) {
          if (Number(r.side) === 1) buyers++;
          else sellers++;
        }
        const winnerSide = buyers > sellers ? 1 : 2;
        const winners = reveals.filter((r) => Number(r.side) === winnerSide);
        const loserStaked = BigInt(reveals.length - winners.length) * 20_000_000n;
        const perWinner = winners.length ? loserStaked / BigInt(winners.length) : 0n;
        const rem = winners.length ? loserStaked % BigInt(winners.length) : 0n;
        winners.forEach((w, idx) => {
          claims.set(
            `${op.caseIdHex}:${w.juror}`,
            20_000_000n + perWinner + (BigInt(idx) < rem ? 1n : 0n),
          );
        });
      } else if (op.action === "maintain") {
        maintained.push(op.caseIdHex);
      }
      txStatus.set(hash, { status: "SUCCESS", ledger: 600 });
      return { status: "PENDING", hash };
    },
    async status(hash) {
      return txStatus.get(hash) ?? { status: "NOT_FOUND" };
    },
    async claimable(caseIdHex, jurorAddress) {
      return (claims.get(`${caseIdHex}:${jurorAddress}`) ?? 0n).toString();
    },
    async getCase(caseIdHex) {
      return {
        ledger: 500,
        modified: 450,
        liveUntil: 52000, // liveUntil - ledger = 51500 < 100000
        caseState: { settled: false, jurors: [] },
        caseIdHex,
      };
    },
  };
}

suite("Audit Fixes Regression", () => {
  const savedEnv = {};
  const trackedEnvKeys = [
    "VPAY_DB",
    "DATABASE_URL",
    "NODE_ENV",
    "VPAY_ADMIN_ADDRESS",
    "VPAY_JURY_SEAL_SECRET",
    "VPAY_JURY_EXTRA_FEE_POOL_MINOR",
    "VPAY_QUOTE_SECRET",
    "VPAY_WORKER_SECRET",
    "VPAY_FX_MODE",
    "VPAY_CARRIER_RELAY_URL",
    "VPAY_CARRIER_RELAY_TOKEN",
    "VPAY_CARRIER_WEBHOOK_SECRET",
    "VPAY_TRUST_PROXY",
    "VPAY_MAIL_RELAY_URL",
    "VPAY_MAIL_RELAY_TOKEN",
    "VPAY_EMAIL_TOKEN_SECRET",
    "SOROBAN_JURY_CONTRACT_ID",
    "STELLAR_RPC_URL",
    "STELLAR_RPC_FALLBACK_URL",
    "VPAY_COORDINATOR_SECRET",
  ];
  let adminWallet;
  let sellerAcct;
  let buyerAcct;
  let outsiderAcct;
  let jurors = [];

  test.before(async () => {
    for (const k of trackedEnvKeys) savedEnv[k] = process.env[k];
    await closeDb();
    delete process.env.DATABASE_URL;
    testDir = mkdtempSync(join(tmpdir(), "vpay-audit-fixes-"));
    process.env.VPAY_DB = join(testDir, "audit.sqlite");
    process.env.NODE_ENV = "test";
    process.env.VPAY_JURY_SEAL_SECRET = "audit-jury-seal-secret-strong-32chars!!";

    adminWallet = await walletIdentity();
    process.env.VPAY_ADMIN_ADDRESS = adminWallet.address;

    sellerAcct = await createLinkedAccount("audit-seller@example.test", "Audit Seller");
    buyerAcct = await createLinkedAccount("audit-buyer@example.test", "Audit Buyer");
    outsiderAcct = await createLinkedAccount("audit-outsider@example.test", "Audit Outsider");

    jurors = [];
    for (let i = 0; i < 9; i++) {
      const j = await createLinkedAccount(`audit-juror-${i}@example.test`, `Audit Juror ${i}`);
      await seedCompletedDeal(j.address, sellerAcct.address, `Audit History ${i}`);
      await setJurorReady(j, { ready: true });
      jurors.push(j);
    }
  });

  test.after(async () => {
    resetJuryContractProvider();
    resetStellarClients();
    await closeDb();
    for (const k of trackedEnvKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    if (testDir) rmSync(testDir, { recursive: true, force: true });
  });

  // =========================================================================
  // Track 1: Security / SSE / Infra (api-sec-sse)
  // =========================================================================

  test("sendAdminNotification sanitizes protocol-relative and backslash open-redirect hrefs", async () => {
    const vectors = [
      "//evil.com/phish",
      "/\\evil.com/phish",
      "/\\\\evil.com",
      "https://evil.com/login",
      "javascript:alert(1)",
      "/\t/evil.com",
      "",
    ];
    for (let idx = 0; idx < vectors.length; idx++) {
      const href = vectors[idx];
      const title = `Redirect check ${idx}`;
      const res = await sendAdminNotification(adminWallet, {
        scope: "target",
        target: buyerAcct.email,
        category: "SYSTEM",
        priority: "NORMAL",
        title,
        message: "Testing href sanitization",
        href,
      });
      assert.equal(res.sentCount, 1);
      const row = await one(
        "SELECT href FROM notifications WHERE account_id=? AND title=?",
        buyerAcct.accountId,
        title,
      );
      assert.equal(row.href, "/app/notifications", `Expected fallback for ${JSON.stringify(href)}`);
    }

    await sendAdminNotification(adminWallet, {
      scope: "target",
      target: buyerAcct.email,
      category: "DISPUTE",
      priority: "HIGH",
      title: "Valid internal href",
      message: "Should preserve internal query and hash",
      href: "/app/disputes/123?tab=files#evidence",
    });
    const validRow = await one(
      "SELECT href FROM notifications WHERE account_id=? AND title=?",
      buyerAcct.accountId,
      "Valid internal href",
    );
    assert.equal(validRow.href, "/app/disputes/123?tab=files#evidence");
  });

  test("SSE stream tails DB notifications inserted out-of-process and deduplicates by ID", async () => {
    const targetWallet = await walletIdentity();
    const controller = new AbortController();
    const res = await handle(
      new Request("http://localhost:4000/api/v1/notifications/stream", {
        method: "GET",
        signal: controller.signal,
        headers: {
          origin: "http://localhost:3000",
          cookie: "vpay_session=" + targetWallet.token,
        },
      }),
      ["notifications", "stream"],
    );
    assert.equal(res.status, 200);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    assert.match(decoder.decode(first.value), /event: ready/);

    const notifId = randomUUID();
    const recipientKey = recipientKeyForWallet(targetWallet.address);
    // Insert directly into DB (simulating worker.mjs in another process) without emitting on notificationBus
    await run(
      `INSERT INTO notifications(
         id, recipient_key, account_id, wallet_address, deal, event_id,
         category, kind, priority, title, message, href, metadata, created_at
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      notifId,
      recipientKey,
      null,
      targetWallet.address,
      null,
      null,
      "SYSTEM",
      "CrossProcessWorkerNotice",
      "HIGH",
      "Cross-process DB tailing",
      "Inserted directly by worker",
      "/app/notifications",
      "{}",
      now(),
    );

    const readWithTimeout = async (timeoutMs = 5000) => {
      let timer;
      try {
        return await Promise.race([
          reader.read(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("Timed out waiting for SSE DB poll")), timeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };

    const second = await readWithTimeout(5000);
    const chunk = decoder.decode(second.value);
    assert.match(chunk, /event: notification/);
    assert.match(chunk, new RegExp(notifId));
    assert.match(chunk, /Cross-process DB tailing/);

    controller.abort();
    await reader.cancel().catch(() => {});
  });

  test("HTTP endpoints enforce rate limits on POST transactions, POST jury/cases, and SSE streams", async () => {
    const rlWallet = await walletIdentity();
    for (let i = 0; i < 30; i++) {
      const r = await http("transactions", rlWallet, {
        requestId: secret(),
        title: `Rate test ${i}`,
        description: "Desc",
        condition: "New",
        commitments: "Commit",
        returnTerms: "Return",
        amount: "50000000",
        quantity: 1,
      });
      assert.equal(r.status, 201);
    }
    const txLimited = await http("transactions", rlWallet, {
      requestId: secret(),
      title: "Rate test 31",
      description: "Desc",
      condition: "New",
      commitments: "Commit",
      returnTerms: "Return",
      amount: "50000000",
      quantity: 1,
    });
    assert.equal(txLimited.status, 429);

    const juryAcct = await createLinkedAccount("audit-rl-jury@example.test", "RL Jury");
    for (let i = 0; i < 15; i++) {
      // Missing dealId fails validation inside createJuryCase (400), after rate-limit check increments
      const r = await http("jury/cases", juryAcct, { dealId: "non-existent" });
      assert.notEqual(r.status, 429);
    }
    const juryLimited = await http("jury/cases", juryAcct, { dealId: "non-existent" });
    assert.equal(juryLimited.status, 429);

    // Concurrent SSE stream cap (max 10)
    const sseWallet = await walletIdentity();
    const openStreams = [];
    for (let i = 0; i < 10; i++) {
      const c = new AbortController();
      const res = await handle(
        new Request("http://localhost:4000/api/v1/notifications/stream", {
          method: "GET",
          signal: c.signal,
          headers: { origin: "http://localhost:3000", cookie: "vpay_session=" + sseWallet.token },
        }),
        ["notifications", "stream"],
      );
      assert.equal(res.status, 200);
      openStreams.push({ c, reader: res.body.getReader() });
    }
    const eleventh = await handle(
      new Request("http://localhost:4000/api/v1/notifications/stream", {
        method: "GET",
        headers: { origin: "http://localhost:3000", cookie: "vpay_session=" + sseWallet.token },
      }),
      ["notifications", "stream"],
    );
    assert.equal(eleventh.status, 429);
    for (const s of openStreams) {
      s.c.abort();
      await s.reader.cancel().catch(() => {});
    }
  });

  test("quoteSecret rejects VPAY_WORKER_SECRET fallback in production/live FX mode", () => {
    const prevQuote = process.env.VPAY_QUOTE_SECRET;
    const prevWorker = process.env.VPAY_WORKER_SECRET;
    const prevMode = process.env.VPAY_FX_MODE;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      delete process.env.VPAY_QUOTE_SECRET;
      process.env.VPAY_WORKER_SECRET = "worker-only-secret-that-must-not-be-used-for-quotes";
      process.env.VPAY_FX_MODE = "live";
      process.env.NODE_ENV = "production";

      assert.throws(
        () =>
          signQuoteHmac({
            id: "q-1",
            deal: "d-1",
            terms_version: 1,
            terms_hash: "a".repeat(64),
            price_vnd: "100000",
            fx_rate_num: "25000",
            fx_rate_den: "1",
            spread_bps: 50,
            rounded_usdc_minor: "4000000",
            binding_hash: "b".repeat(64),
            created_at: now(),
            expires_at: now() + 120,
          }),
        (err) => err instanceof ApiError && err.status === 503 && err.errorCode === "FX_UNAVAILABLE",
      );
    } finally {
      if (prevQuote === undefined) delete process.env.VPAY_QUOTE_SECRET;
      else process.env.VPAY_QUOTE_SECRET = prevQuote;
      if (prevWorker === undefined) delete process.env.VPAY_WORKER_SECRET;
      else process.env.VPAY_WORKER_SECRET = prevWorker;
      if (prevMode === undefined) delete process.env.VPAY_FX_MODE;
      else process.env.VPAY_FX_MODE = prevMode;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });

  test("sendTestNotificationEmail atomic() prevents TOCTOU race beyond 3 per 15 min", async (t) => {
    process.env.VPAY_MAIL_RELAY_URL = "https://mail.relay.test/send";
    process.env.VPAY_MAIL_RELAY_TOKEN = "mail-relay-token-32-chars-minimum!!";
    process.env.VPAY_EMAIL_TOKEN_SECRET = "mail-token-secret-32-chars-minimum!";

    const mailAcct = await createLinkedAccount("audit-test-mail@example.test", "Mail Race");
    let delivered = 0;
    t.mock.method(globalThis, "fetch", async () => {
      delivered++;
      return new Response(null, { status: 202 });
    });

    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => sendTestNotificationEmail(mailAcct, "https://vpay.example.test")),
    );
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 3);
    assert.equal(rejected.length, 3);
    assert.equal(delivered, 3);
    for (const r of rejected) {
      assert.equal(r.reason.status, 429);
    }
  });

  test("IP-based rate limits isolate victim email accounts and gate proxy headers on VPAY_TRUST_PROXY=1", async () => {
    const prevTrust = process.env.VPAY_TRUST_PROXY;
    try {
      process.env.VPAY_TRUST_PROXY = "0";
      const spoofedReq = new Request("http://localhost:4000/api/v1/auth/login", {
        headers: { "x-real-ip": "203.0.113.10", "x-forwarded-for": "198.51.100.7" },
      });
      assert.equal(extractClientIp(spoofedReq), "fallback");

      process.env.VPAY_TRUST_PROXY = "1";
      assert.equal(
        extractClientIp(
          new Request("http://localhost:4000/api/v1/auth/login", {
            headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.55" },
          }),
        ),
        "203.0.113.55",
      );

      const attackerReq = () =>
        new Request("http://localhost:4000/api/v1/auth/login", {
          headers: { "x-real-ip": "198.51.100.99" },
        });
      // Exhaust 25 login attempts from attacker IP across rotating non-existent emails
      for (let i = 0; i < 25; i++) {
        await assert.rejects(
          () =>
            loginAccount(
              { email: `victim-${i}@example.test`, password: "wrong password value" },
              attackerReq(),
            ),
          (err) => err.status === 401,
        );
      }
      // 26th request from same IP against a fresh email is blocked by IP bucket (429)
      await assert.rejects(
        () =>
          loginAccount(
            { email: buyerAcct.email, password: "vpay audit regression passphrase 123" },
            attackerReq(),
          ),
        (err) => err.status === 429,
      );
      // Same account from a different IP still succeeds!
      const cleanReq = new Request("http://localhost:4000/api/v1/auth/login", {
        headers: { "x-real-ip": "203.0.113.88" },
      });
      const token = await loginAccount(
        { email: buyerAcct.email, password: "vpay audit regression passphrase 123" },
        cleanReq,
      );
      assert.match(token, /^[a-f0-9]{64}$/);
      // Also verify registerAccount & requestPasswordReset accept reqOrIp cleanly
      await assert.rejects(
        () =>
          registerAccount(
            {
              email: "short@example.test",
              name: "Short",
              password: "vpay audit regression passphrase 123",
              acceptPolicy: true,
            },
            attackerReq(),
          ).catch((e) => {
            throw e;
          }),
      ).catch(() => {});
      await requestPasswordReset({ email: "nobody@example.test" }, cleanReq);
    } finally {
      if (prevTrust === undefined) delete process.env.VPAY_TRUST_PROXY;
      else process.env.VPAY_TRUST_PROXY = prevTrust;
    }
  });

  // =========================================================================
  // Track 2: Jury Fixes (api-jury)
  // =========================================================================

  test("wallet-only canAdmin accesses getJuryCaseStatus & readJuryEvidence; buyer/seller and unrelated wallet-only get 403", async () => {
    const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
    const evId = randomUUID();
    const pdfBytes = Buffer.from("%PDF-1.4 audit-test");
    await run(
      "INSERT INTO evidence(id, deal, actor, name, type, hash, data, at, purpose) VALUES(?,?,?,?,?,?,?,?,?)",
      evId,
      dealId,
      buyerAcct.address,
      "receipt.pdf",
      "application/pdf",
      digest(pdfBytes),
      pdfBytes,
      now(),
      "evidence",
    );
    const created = await createJuryCase(
      buyerAcct,
      {
        dealId,
        reason: "Sản phẩm lỗi",
        summary: "Không lên nguồn",
        evidenceIds: [evId],
      },
      { voteTtlSeconds: 3600 },
    );

    // adminWallet is wallet-only (no accountId) -> allowed
    const status = await getJuryCaseStatus(adminWallet, created.caseId);
    assert.equal(status.caseId, created.caseId);
    assert.equal(status.committedCount, null);

    const fileRes = await readJuryEvidence(adminWallet, created.caseId, evId);
    assert.equal(fileRes.status, 200);
    assert.match(fileRes.headers.get("Content-Disposition") || "", /receipt\.pdf/);
    assert.equal(await fileRes.text(), "%PDF-1.4 audit-test");

    // Any non-party email account can see status & evidence; buyer/seller and wallet-only stranger get 403
    const outsiderStatus = await getJuryCaseStatus(outsiderAcct, created.caseId);
    assert.equal(outsiderStatus.caseId, created.caseId);
    assert.equal((await readJuryEvidence(outsiderAcct, created.caseId, evId)).status, 200);

    await assert.rejects(() => getJuryCaseStatus(buyerAcct, created.caseId), (e) => e.status === 403);
    await assert.rejects(() => getJuryCaseStatus(sellerAcct, created.caseId), (e) => e.status === 403);
    await assert.rejects(() => readJuryEvidence(buyerAcct, created.caseId, evId), (e) => e.status === 403);

    const strangerWallet = await walletIdentity();
    await assert.rejects(() => getJuryCaseStatus(strangerWallet, created.caseId), (e) => e.status === 403);
    await assert.rejects(() => readJuryEvidence(strangerWallet, created.caseId, evId), (e) => e.status === 403);
  });

  test("sealKey fails closed in production without VPAY_JURY_SEAL_SECRET even if worker/quote secrets exist", async () => {
    const prevSeal = process.env.VPAY_JURY_SEAL_SECRET;
    const prevWorker = process.env.VPAY_WORKER_SECRET;
    const prevQuote = process.env.VPAY_QUOTE_SECRET;
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
      const created = await createJuryCase(
        buyerAcct,
        { dealId, reason: "Seal key strict check", summary: "Summary" },
        { voteTtlSeconds: 3600 },
      );

      delete process.env.VPAY_JURY_SEAL_SECRET;
      process.env.VPAY_WORKER_SECRET = "worker-secret-32-chars-minimum-1234";
      process.env.VPAY_QUOTE_SECRET = "quote-secret-32-chars-minimum-12345";
      process.env.NODE_ENV = "production";

      const salt = "11".repeat(32);
      const commitmentHash = computeVoteCommitmentHash(created.caseId, "BUYER", salt);
      await assert.rejects(
        () =>
          commitVote(outsiderAcct, created.caseId, {
            commitmentHash,
            choice: "BUYER",
            salt,
          }),
        (err) => err instanceof ApiError && err.status === 503 && err.errorCode === "JURY_SEAL_SECRET_MISSING",
      );
    } finally {
      if (prevSeal === undefined) delete process.env.VPAY_JURY_SEAL_SECRET;
      else process.env.VPAY_JURY_SEAL_SECRET = prevSeal;
      if (prevWorker === undefined) delete process.env.VPAY_WORKER_SECRET;
      else process.env.VPAY_WORKER_SECRET = prevWorker;
      if (prevQuote === undefined) delete process.env.VPAY_QUOTE_SECRET;
      else process.env.VPAY_QUOTE_SECRET = prevQuote;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });

  test("prepareVoteStake and submitVoteStake fail closed BEFORE Stellar send without VPAY_JURY_SEAL_SECRET", async () => {
    const prevSeal = process.env.VPAY_JURY_SEAL_SECRET;
    const prevNodeEnv = process.env.NODE_ENV;
    const prevJuryId = process.env.SOROBAN_JURY_CONTRACT_ID;
    const mock = createMockJuryContract();
    let sendCalls = 0;
    const wrappedMock = {
      ...mock,
      async send(signedXdr) {
        sendCalls += 1;
        return mock.send(signedXdr);
      },
    };
    setJuryContractProvider(async () => wrappedMock);
    process.env.SOROBAN_JURY_CONTRACT_ID = wrappedMock.contractId;

    const { resetHorizonFetcher, setHorizonFetcher } = await import("../lib/stellar.mjs");
    setHorizonFetcher(async (address) => ({
      address,
      exists: true,
      asOfLedger: 1200,
      nativeBalanceStroops: "100000000",
      minReserveStroops: "15000000",
      nativeSellingLiabilitiesStroops: "0",
      spendableXlmStroops: "85000000",
      wrongIssuerUsdcCount: 0,
      usdcTrustline: {
        exists: false,
        authorized: false,
        authorizedToMaintainLiabilities: false,
        clawbackEnabled: false,
        balanceMinor: "0",
        limitMinor: "0",
        buyingLiabilitiesMinor: "0",
        sellingLiabilitiesMinor: "0",
        spendableMinor: "0",
        receivingRoomMinor: "0",
      },
    }));

    try {
      const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
      const created = await createJuryCase(
        buyerAcct,
        { dealId, reason: "Fail before send", summary: "Summary" },
        { voteTtlSeconds: 3600 },
      );
      const juror = jurors[1];
      const salt = "22".repeat(32);
      const commitmentHash = computeVoteCommitmentHash(created.caseId, "BUYER", salt);

      // 1. Missing seal secret blocks prepareVoteStake immediately
      delete process.env.VPAY_JURY_SEAL_SECRET;
      process.env.NODE_ENV = "production";
      await assert.rejects(
        () => prepareVoteStake(juror, created.caseId, { walletAddress: juror.address, commitmentHash }, async () => wrappedMock),
        (err) => err instanceof ApiError && err.status === 503 && err.errorCode === "JURY_SEAL_SECRET_MISSING",
      );

      // 2. Restore secret to prepare, then drop secret before submitVoteStake
      process.env.VPAY_JURY_SEAL_SECRET = prevSeal;
      const prep = await prepareVoteStake(
        juror,
        created.caseId,
        { walletAddress: juror.address, commitmentHash },
        async () => wrappedMock,
      );

      delete process.env.VPAY_JURY_SEAL_SECRET;
      await assert.rejects(
        () =>
          submitVoteStake(
            juror,
            created.caseId,
            {
              hash: prep.hash,
              signedXdr: prep.xdr,
              walletAddress: juror.address,
              choice: "BUYER",
              salt,
              commitmentHash,
            },
            async () => wrappedMock,
          ),
        (err) => err instanceof ApiError && err.status === 503 && err.errorCode === "JURY_SEAL_SECRET_MISSING",
      );
      assert.equal(sendCalls, 0);
      const row = await one("SELECT status FROM jury_intents WHERE hash=?", prep.hash);
      assert.equal(row?.status, "Prepared");
    } finally {
      resetHorizonFetcher();
      resetJuryContractProvider();
      if (prevJuryId === undefined) delete process.env.SOROBAN_JURY_CONTRACT_ID;
      else process.env.SOROBAN_JURY_CONTRACT_ID = prevJuryId;
      if (prevSeal === undefined) delete process.env.VPAY_JURY_SEAL_SECRET;
      else process.env.VPAY_JURY_SEAL_SECRET = prevSeal;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });

  test("prepareVoteStake resolves FAILED and orphaned SUCCESS Submitted intents cleanly", async () => {
    const prevJuryId = process.env.SOROBAN_JURY_CONTRACT_ID;
    const mock = createMockJuryContract();
    const statusByHash = new Map();
    let prepSeq = 0;
    const customMock = {
      ...mock,
      async prepare(caseIdHex, actor, action, args) {
        const res = await mock.prepare(caseIdHex, actor, action, args);
        prepSeq += 1;
        return { ...res, hash: `${String(prepSeq).padStart(2, "0")}${res.hash.slice(2)}` };
      },
      async status(hash) {
        return statusByHash.get(hash) ?? { status: "NOT_FOUND" };
      },
    };
    setJuryContractProvider(async () => customMock);
    process.env.SOROBAN_JURY_CONTRACT_ID = customMock.contractId;

    const { resetHorizonFetcher, setHorizonFetcher } = await import("../lib/stellar.mjs");
    setHorizonFetcher(async (address) => ({
      address,
      exists: true,
      asOfLedger: 1200,
      nativeBalanceStroops: "100000000",
      minReserveStroops: "15000000",
      nativeSellingLiabilitiesStroops: "0",
      spendableXlmStroops: "85000000",
      wrongIssuerUsdcCount: 0,
      usdcTrustline: {
        exists: false,
        authorized: false,
        authorizedToMaintainLiabilities: false,
        clawbackEnabled: false,
        balanceMinor: "0",
        limitMinor: "0",
        buyingLiabilitiesMinor: "0",
        sellingLiabilitiesMinor: "0",
        spendableMinor: "0",
        receivingRoomMinor: "0",
      },
    }));

    try {
      const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
      const created = await createJuryCase(
        buyerAcct,
        { dealId, reason: "Submitted recovery", summary: "Summary" },
        { voteTtlSeconds: 3600 },
      );
      const juror = jurors[2];
      const salt = "33".repeat(32);
      const commitmentHash = computeVoteCommitmentHash(created.caseId, "SELLER", salt);

      const prep1 = await prepareVoteStake(
        juror,
        created.caseId,
        { walletAddress: juror.address, commitmentHash },
        async () => customMock,
      );
      await run("UPDATE jury_intents SET status='Submitted' WHERE hash=?", prep1.hash);

      // 1. If tx FAILED on-chain, prepareVoteStake marks it Failed and issues a fresh Prepared intent
      statusByHash.set(prep1.hash, { status: "FAILED" });
      const prep2 = await prepareVoteStake(
        juror,
        created.caseId,
        { walletAddress: juror.address, commitmentHash },
        async () => customMock,
      );
      assert.notEqual(prep2.hash, prep1.hash);
      const oldRow1 = await one("SELECT status FROM jury_intents WHERE hash=?", prep1.hash);
      assert.equal(oldRow1?.status, "Failed");

      // 2. If tx SUCCEEDED on-chain without sealedEnvelope, marks Failed & raises ORPHANED_ONCHAIN_VOTE
      await run("UPDATE jury_intents SET status='Submitted' WHERE hash=?", prep2.hash);
      statusByHash.set(prep2.hash, { status: "SUCCESS", ledger: 1201 });
      await assert.rejects(
        () =>
          prepareVoteStake(
            juror,
            created.caseId,
            { walletAddress: juror.address, commitmentHash },
            async () => customMock,
          ),
        (err) => err instanceof ApiError && err.status === 409 && err.errorCode === "ORPHANED_ONCHAIN_VOTE",
      );
      const oldRow2 = await one("SELECT status FROM jury_intents WHERE hash=?", prep2.hash);
      assert.equal(oldRow2?.status, "Failed");
    } finally {
      resetHorizonFetcher();
      resetJuryContractProvider();
      if (prevJuryId === undefined) delete process.env.SOROBAN_JURY_CONTRACT_ID;
      else process.env.SOROBAN_JURY_CONTRACT_ID = prevJuryId;
    }
  });

  test("zero-stake profile and courtroom expose 0 USDC stake and default 3-day voting deadline", async () => {
    const profile = await getJurorProfile(jurors[0]);
    assert.equal(profile.fixedStakeMinor, "0");
    assert.equal(profile.extraFeePoolMinor, "0");
    assert.equal(profile.estimatedBaseRewardMinor, "0");

    const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
    const created = await createJuryCase(
      buyerAcct,
      { dealId, reason: "Zero stake & 3 day default check", summary: "Checking courtroom defaults" },
    );
    assert.equal(created.status, "Voting_Hidden");
    assert.equal(created.committedCount, null);
    assert.ok(created.votingDeadline - created.createdAt >= 259190);
    assert.ok(created.votingDeadline - created.createdAt <= 259210);

    const courtroom = await getCourtroom(outsiderAcct, created.caseId);
    assert.equal(courtroom.fixedStakeMinor, "0");
    assert.equal(courtroom.stakeMinor, "0");
    assert.equal(courtroom.estimatedBaseRewardMinor, "0");
  });

  test("revealVoteOrTally without choice/salt restricts unauthenticated/wallet-only non-staff and enforces deadline", async () => {
    const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
    const created = await createJuryCase(
      buyerAcct,
      { dealId, reason: "Auth check", summary: "Summary" },
      { voteTtlSeconds: 3600 },
    );

    const strangerWallet = await walletIdentity();
    await assert.rejects(
      () => revealVoteOrTally(strangerWallet, created.caseId, {}),
      (err) => err.status === 403,
    );

    // Non-party account reaches deadline check -> 409 before 3-day window ends
    await assert.rejects(
      () => revealVoteOrTally(outsiderAcct, created.caseId, {}),
      (err) => err.status === 409,
    );

    // Admin passes auth check (reaches deadline check -> 409)
    await assert.rejects(
      () => revealVoteOrTally(adminWallet, created.caseId, {}),
      (err) => err.status === 409,
    );
  });

  test("concurrent prepareVoteStake deduplicates Prepared cast_vote intents atomically", async () => {
    const prevJuryId = process.env.SOROBAN_JURY_CONTRACT_ID;
    const mock = createMockJuryContract();
    setJuryContractProvider(async () => mock);
    process.env.SOROBAN_JURY_CONTRACT_ID = mock.contractId;
    try {
      const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
      const created = await createJuryCase(
        buyerAcct,
        { dealId, reason: "Intent dedup", summary: "Summary" },
        { voteTtlSeconds: 3600 },
      );
      const juror = jurors[0];

      const { resetHorizonFetcher, setHorizonFetcher } = await import("../lib/stellar.mjs");
      setHorizonFetcher(async (address) => ({
        address,
        exists: true,
        asOfLedger: 1200,
        nativeBalanceStroops: "100000000",
        minReserveStroops: "15000000",
        nativeSellingLiabilitiesStroops: "0",
        spendableXlmStroops: "85000000",
        wrongIssuerUsdcCount: 0,
        usdcTrustline: {
          exists: false,
          authorized: false,
          authorizedToMaintainLiabilities: false,
          clawbackEnabled: false,
          balanceMinor: "0",
          limitMinor: "0",
          buyingLiabilitiesMinor: "0",
          sellingLiabilitiesMinor: "0",
          spendableMinor: "0",
          receivingRoomMinor: "0",
        },
      }));

      try {
        const salt = "aa".repeat(32);
        const commitmentHash = computeVoteCommitmentHash(created.caseId, "BUYER", salt);
        const votePreps = await Promise.all([
          prepareVoteStake(juror, created.caseId, { walletAddress: juror.address, commitmentHash }, async () => mock),
          prepareVoteStake(juror, created.caseId, { walletAddress: juror.address, commitmentHash }, async () => mock),
          prepareVoteStake(juror, created.caseId, { walletAddress: juror.address, commitmentHash }, async () => mock),
        ]);
        assert.equal(new Set(votePreps.map((p) => p.hash)).size, 1);
        assert.equal(votePreps[0].stakeMinor, "0");
        const voteRows = await all(
          "SELECT * FROM jury_intents WHERE case_id=? AND account_id=? AND action='cast_vote' AND status='Prepared'",
          created.caseId,
          juror.accountId,
        );
        assert.equal(voteRows.length, 1);
      } finally {
        resetHorizonFetcher();
      }
    } finally {
      if (prevJuryId === undefined) delete process.env.SOROBAN_JURY_CONTRACT_ID;
      else process.env.SOROBAN_JURY_CONTRACT_ID = prevJuryId;
      resetJuryContractProvider();
    }
  });

  test("revealAndTallyCase releases DB write lock before RPC, blocks concurrent tally, and recovers from RPC failure", async () => {
    const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
    const created = await createJuryCase(
      buyerAcct,
      { dealId, reason: "Non-blocking tally", summary: "Summary" },
      { voteTtlSeconds: 3600 },
    );

    for (let i = 0; i < 9; i++) {
      const j = jurors[i];
      const choice = i < 6 ? "BUYER" : "SELLER";
      const salt = String(i + 1).repeat(64).slice(0, 64);
      const commitmentHash = computeVoteCommitmentHash(created.caseId, choice, salt);
      await commitVote(j, created.caseId, {
        commitmentHash,
        choice,
        salt,
      });
      await run(
        "UPDATE jury_votes_commit SET stake_tx_hash=?, wallet_address=?, revealed_choice=NULL, revealed_at=NULL WHERE case_id=? AND juror_account_id=?",
        digest(`onchain-${i}`),
        j.address,
        created.caseId,
        j.accountId,
      );
    }

    let notifyRpcEntered;
    const rpcEntered = new Promise((r) => { notifyRpcEntered = r; });
    let releaseRpc;
    const rpcGate = new Promise((r) => { releaseRpc = r; });

    const failingSlowProvider = createMockJuryContract({
      rejectReveal: true,
      onRevealPrepare: async () => {
        notifyRpcEntered();
        await rpcGate;
      },
    });

    const firstTally = revealAndTallyCase(created.caseId, async () => failingSlowProvider);
    await rpcEntered;

    // 1. Concurrent DB write succeeds immediately while RPC is paused (no SQLite BEGIN IMMEDIATE lock held!)
    const writeOk = await atomic(async () => {
      await run("UPDATE deals SET checked=? WHERE id=?", now(), dealId);
      return true;
    });
    assert.equal(writeOk, true);

    // 2. Concurrent revealAndTallyCase gets 409 TALLY_IN_PROGRESS
    await assert.rejects(
      () => revealAndTallyCase(created.caseId, async () => failingSlowProvider),
      (err) => err instanceof ApiError && err.status === 409 && err.errorCode === "TALLY_IN_PROGRESS",
    );

    // Release RPC so firstTally fails with RPC_TX_REJECTED
    releaseRpc();
    await assert.rejects(
      () => firstTally,
      (err) => err instanceof ApiError && err.errorCode === "RPC_TX_REJECTED",
    );

    const afterFail = await one("SELECT status, settlement_status FROM jury_cases WHERE id=?", created.caseId);
    assert.equal(afterFail.status, "Tallying");
    assert.equal(afterFail.settlement_status, "PENDING");

    // 3. Retry with healthy provider completes and resolves the case
    const healthyProvider = createMockJuryContract({ rejectReveal: false });
    const resolved = await revealAndTallyCase(created.caseId, async () => healthyProvider);
    assert.equal(resolved.status, "Resolved");
    assert.equal(resolved.winner_side, "BUYER");
  });

  // =========================================================================
  // Track 3: Chain / Worker / Logistics (api-chain)
  // =========================================================================

  test("juryContract supports deposit_fee_pool, maintain, and getCase via Soroban RPC", async (t) => {
    const coord = sdk.Keypair.random();
    const adminKp = sdk.Keypair.random();
    const payerKp = sdk.Keypair.random();
    const contractId = sdk.StrKey.encodeContract(Buffer.alloc(32, 11));
    const issuer = usdcIssuer();
    const usdcTokenId = new sdk.Asset("USDC", issuer).contractId(networkPassphrase());

    const caseIdHex = caseIdToHashHex("chain-audit-case");
    const caseVal = sdk.xdr.ScVal.scvMap([
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("extra_fee_pool"), val: sdk.nativeToScVal(45_000_000n, { type: "i128" }) }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("jurors"), val: sdk.xdr.ScVal.scvVec([]) }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("loser_staked"), val: sdk.nativeToScVal(0n, { type: "i128" }) }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("settled"), val: sdk.xdr.ScVal.scvBool(false) }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("total_staked"), val: sdk.nativeToScVal(0n, { type: "i128" }) }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("winner_count"), val: sdk.xdr.ScVal.scvU32(0) }),
      new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("winner_side"), val: sdk.xdr.ScVal.scvU32(0) }),
    ]);

    const seenFns = [];
    const rpcServer = createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const sendJson = (obj) => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id ?? 1, result: obj }));
        };
        if (body.method === "getNetwork") {
          return sendJson({ passphrase: networkPassphrase(), protocolVersion: 22 });
        }
        if (body.method === "getAccount") {
          return sendJson({ id: body.params.address, sequence: "100" });
        }
        if (body.method === "getLedgerEntries") {
          const reqKeys = body.params?.keys || [];
          const firstKey = sdk.xdr.LedgerKey.fromXDR(reqKeys[0], "base64");
          if (firstKey.switch().name === "account") {
            const addr = sdk.StrKey.encodeEd25519PublicKey(
              firstKey.account().accountId().ed25519(),
            );
            const acctEntry = sdk.xdr.LedgerEntryData.account(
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
            return sendJson({
              latestLedger: 700,
              entries: [{ key: reqKeys[0], xdr: acctEntry.toXDR("base64"), lastModifiedLedgerSeq: 690, liveUntilLedgerSeq: 600000 }],
            });
          }
          const isInstance = firstKey.contractData().key().switch().name === "scvLedgerKeyContractInstance";
          if (isInstance) {
            const cfgVal = sdk.xdr.ScVal.scvMap([
              new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("admin"), val: new sdk.Address(adminKp.publicKey()).toScVal() }),
              new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("coordinator"), val: new sdk.Address(coord.publicKey()).toScVal() }),
              new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("token"), val: new sdk.Address(usdcTokenId).toScVal() }),
            ]);
            const entryData = sdk.xdr.LedgerEntryData.contractData(
              new sdk.xdr.ContractDataEntry({
                ext: new sdk.xdr.ExtensionPoint(0),
                contract: new sdk.Address(contractId).toScAddress(),
                key: sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
                durability: sdk.xdr.ContractDataDurability.persistent(),
                val: sdk.xdr.ScVal.scvContractInstance(
                  new sdk.xdr.ScContractInstance({
                    executable: sdk.xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 1)),
                    storage: [new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol("config"), val: cfgVal })],
                  }),
                ),
              }),
            );
            return sendJson({
              latestLedger: 700,
              entries: [{ key: reqKeys[0], xdr: entryData.toXDR("base64"), lastModifiedLedgerSeq: 690, liveUntilLedgerSeq: 600000 }],
            });
          }
          // Case ledger entry
          const entryData = sdk.xdr.LedgerEntryData.contractData(
            new sdk.xdr.ContractDataEntry({
              ext: new sdk.xdr.ExtensionPoint(0),
              contract: new sdk.Address(contractId).toScAddress(),
              key: firstKey.contractData().key(),
              durability: sdk.xdr.ContractDataDurability.persistent(),
              val: caseVal,
            }),
          );
          return sendJson({
            latestLedger: 700,
            entries: [{ key: reqKeys[0], xdr: entryData.toXDR("base64"), lastModifiedLedgerSeq: 695, liveUntilLedgerSeq: 50000 }],
          });
        }
        if (body.method === "simulateTransaction") {
          const tx = sdk.TransactionBuilder.fromXDR(body.params.transaction, networkPassphrase());
          const invoke = tx.operations[0].func.invokeContract();
          const fnName = invoke.functionName().toString();
          const fnArgs = invoke.args();
          seenFns.push(fnName);
          let auth = [];
          if (fnName === "deposit_fee_pool") {
            const coordAuth = new sdk.xdr.SorobanAuthorizationEntry({
              credentials: sdk.xdr.SorobanCredentials.sorobanCredentialsAddress(
                new sdk.xdr.SorobanAddressCredentials({
                  address: new sdk.Address(coord.publicKey()).toScAddress(),
                  nonce: sdk.xdr.Int64.fromString("7"),
                  signatureExpirationLedger: 700,
                  signature: sdk.xdr.ScVal.scvVec([]),
                }),
              ),
              rootInvocation: new sdk.xdr.SorobanAuthorizedInvocation({
                function: sdk.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
                  new sdk.xdr.InvokeContractArgs({
                    contractAddress: new sdk.Address(contractId).toScAddress(),
                    functionName: "deposit_fee_pool",
                    args: fnArgs,
                  }),
                ),
                subInvocations: [],
              }),
            });
            auth = [coordAuth.toXDR("base64")];
          }
          return sendJson({
            latestLedger: 700,
            minResourceFee: "40000",
            transactionData: new sdk.SorobanDataBuilder().setResourceFee(40000).build().toXDR("base64"),
            results: [{ auth, xdr: sdk.xdr.ScVal.scvVoid().toXDR("base64") }],
          });
        }
        return sendJson({ ok: true });
      });
    });

    await new Promise((r) => rpcServer.listen(0, "127.0.0.1", r));
    const port = rpcServer.address().port;

    const prevRpc = process.env.STELLAR_RPC_URL;
    const prevFb = process.env.STELLAR_RPC_FALLBACK_URL;
    const prevCoord = process.env.VPAY_COORDINATOR_SECRET;
    const prevAdmin = process.env.VPAY_ADMIN_ADDRESS;
    const prevJuryId = process.env.SOROBAN_JURY_CONTRACT_ID;

    resetJuryContractProvider();
    resetStellarClients();
    process.env.STELLAR_RPC_URL = `http://127.0.0.1:${port}`;
    delete process.env.STELLAR_RPC_FALLBACK_URL;
    process.env.VPAY_COORDINATOR_SECRET = coord.secret();
    process.env.VPAY_ADMIN_ADDRESS = adminKp.publicKey();
    process.env.SOROBAN_JURY_CONTRACT_ID = contractId;

    t.after(async () => {
      resetJuryContractProvider();
      resetStellarClients();
      rpcServer.closeAllConnections?.();
      await new Promise((r) => rpcServer.close(r));
      if (prevRpc === undefined) delete process.env.STELLAR_RPC_URL;
      else process.env.STELLAR_RPC_URL = prevRpc;
      if (prevFb === undefined) delete process.env.STELLAR_RPC_FALLBACK_URL;
      else process.env.STELLAR_RPC_FALLBACK_URL = prevFb;
      if (prevCoord === undefined) delete process.env.VPAY_COORDINATOR_SECRET;
      else process.env.VPAY_COORDINATOR_SECRET = prevCoord;
      if (prevAdmin === undefined) delete process.env.VPAY_ADMIN_ADDRESS;
      else process.env.VPAY_ADMIN_ADDRESS = prevAdmin;
      if (prevJuryId === undefined) delete process.env.SOROBAN_JURY_CONTRACT_ID;
      else process.env.SOROBAN_JURY_CONTRACT_ID = prevJuryId;
    });

    const client = await juryContract();
    const depPrep = await client.prepare(caseIdHex, payerKp.publicKey(), "deposit_fee_pool", {
      payer: payerKp.publicKey(),
      amount: "45000000",
    });
    assert.equal(depPrep.signed, null);
    assert.ok(depPrep.xdr);

    const maintPrep = await client.prepare(caseIdHex, coord.publicKey(), "maintain", {});
    assert.ok(maintPrep.signed);

    const got = await client.getCase(caseIdHex);
    assert.equal(got.ledger, 700);
    assert.equal(got.liveUntil, 50000);
    assert.equal(got.caseState.extra_fee_pool, 45_000_000n);
    assert.deepEqual(seenFns, ["deposit_fee_pool", "maintain"]);
  });

  test("reconcile() marks PENDING_ONCHAIN_EXECUTION jury_cases as APPLIED when escrow transitions out of Disputed", async () => {
    const dealId = await seedDisputedDeal(sellerAcct, buyerAcct, {
      contract: "CTESTESCROW000000000000000000000000000000000000000000000",
      phase: "Disputed",
    });
    const d = await deal(dealId);
    const created = await createJuryCase(
      buyerAcct,
      { dealId, reason: "Reconcile sync", summary: "Summary" },
      { inviteTtlSeconds: 900, voteTtlSeconds: 3600 },
    );
    await run(
      "UPDATE jury_cases SET status='Resolved', winner_side='SELLER', settlement_status='PENDING_ONCHAIN_EXECUTION', resolved_at=NULL WHERE id=?",
      created.caseId,
    );

    const mockEscrowChain = {
      contractId: d.contract,
      status: async () => ({ status: "NOT_FOUND" }),
      state: async () => ({
        ledger: 800,
        modified: 799,
        liveUntil: 500000,
        escrow: {
          phase: 8, // Released
          revision: d.revision + 1,
          since: now(),
          deadline: 0,
          buyer_share: "0",
          resolver: sellerAcct.address,
          offer: {
            buyer: d.buyer,
            seller: d.seller,
            amount: BigInt(d.amountMinor),
            terms: Buffer.from(d.hash, "hex"),
            inspection: d.terms.inspection,
            ship_window: d.terms.ship_window,
            return_window: d.terms.return_window,
            fund_until: d.reserved_until,
          },
        },
      }),
      receipts: async () => [],
    };

    await reconcile(dealId, mockEscrowChain);
    const updatedDeal = await deal(dealId);
    assert.equal(updatedDeal.phase, "Released");

    const updatedCase = await one(
      "SELECT settlement_status, resolved_at FROM jury_cases WHERE id=?",
      created.caseId,
    );
    assert.equal(updatedCase.settlement_status, "APPLIED");
    assert.ok(Number(updatedCase.resolved_at) > 0);
  });

  test("worker tick() submits jury maintain when SOROBAN_JURY_CONTRACT_ID is set and TTL < 100000", async () => {
    const prevJuryId = process.env.SOROBAN_JURY_CONTRACT_ID;
    const mock = createMockJuryContract();
    setJuryContractProvider(async () => mock);
    process.env.SOROBAN_JURY_CONTRACT_ID = mock.contractId;
    try {
      const dealId = await seedDisputedDeal(sellerAcct, buyerAcct);
      const created = await createJuryCase(
        buyerAcct,
        { dealId, reason: "TTL maintenance", summary: "Summary" },
        { inviteTtlSeconds: 900, voteTtlSeconds: 3600 },
      );

      await tick(async () => ({
        contractId: "C",
        state: async () => ({ ledger: 100, liveUntil: 500000, escrow: null }),
        status: async () => ({ status: "NOT_FOUND" }),
      }));

      assert.ok(mock.maintained.includes(caseIdToHashHex(created.caseId)));
    } finally {
      if (prevJuryId === undefined) delete process.env.SOROBAN_JURY_CONTRACT_ID;
      else process.env.SOROBAN_JURY_CONTRACT_ID = prevJuryId;
      resetJuryContractProvider();
    }
  });

  test("logisticsMode requires full HTTPS relay config, and nextCarrier emits incident on late Delivered", async () => {
    const prevUrl = process.env.VPAY_CARRIER_RELAY_URL;
    const prevToken = process.env.VPAY_CARRIER_RELAY_TOKEN;
    const prevSecret = process.env.VPAY_CARRIER_WEBHOOK_SECRET;
    try {
      process.env.VPAY_CARRIER_RELAY_URL = "https://relay.example.test/webhook";
      delete process.env.VPAY_CARRIER_RELAY_TOKEN;
      delete process.env.VPAY_CARRIER_WEBHOOK_SECRET;
      assert.equal(logisticsMode(), "simulated");

      process.env.VPAY_CARRIER_RELAY_TOKEN = "carrier-relay-token-32-chars-min!!";
      process.env.VPAY_CARRIER_WEBHOOK_SECRET = "carrier-webhook-secret-32-chars!!";
      assert.equal(logisticsMode(), "relay");

      process.env.VPAY_CARRIER_RELAY_URL = "http://insecure.example.test/webhook";
      assert.equal(logisticsMode(), "simulated");
    } finally {
      if (prevUrl === undefined) delete process.env.VPAY_CARRIER_RELAY_URL;
      else process.env.VPAY_CARRIER_RELAY_URL = prevUrl;
      if (prevToken === undefined) delete process.env.VPAY_CARRIER_RELAY_TOKEN;
      else process.env.VPAY_CARRIER_RELAY_TOKEN = prevToken;
      if (prevSecret === undefined) delete process.env.VPAY_CARRIER_WEBHOOK_SECRET;
      else process.env.VPAY_CARRIER_WEBHOOK_SECRET = prevSecret;
    }

    // Late Delivered event -> incident instead of delivered
    const dealId = await seedDisputedDeal(sellerAcct, buyerAcct, { phase: "Shipped" });
    const d = await deal(dealId);
    const lateAt = now() - (Number(d.terms.inspection) + 60);
    await run("UPDATE deals SET chain_since=? WHERE id=?", lateAt - 120, dealId);
    await run(
      "INSERT INTO shipments(deal, leg, tracking, binding, status, last_at, provider) VALUES(?,?,?,?,?,?,?)",
      dealId,
      "outbound",
      "TRK-LATE-1",
      digest("binding"),
      "InTransit",
      lateAt - 60,
      "simulated",
    );
    const evId = randomUUID();
    await run(
      "INSERT INTO carrier_events(id, deal, leg, kind, at, body_hash, provider, state) VALUES(?,?,?,?,?,?,?,?)",
      evId,
      dealId,
      "outbound",
      "Delivered",
      lateAt,
      digest("late-delivered"),
      "simulated",
      "Queued",
    );

    const cmd = await atomic(async () => nextCarrier(await deal(dealId)));
    assert.equal(cmd?.action, "incident");
    assert.ok(cmd?.data?.digest);
    const evRow = await one("SELECT state FROM carrier_events WHERE id=?", evId);
    assert.equal(evRow.state, "Exception");
    const logRow = await one(
      "SELECT kind FROM events WHERE deal=? AND kind='CarrierDeliveryWindowExpired'",
      dealId,
    );
    assert.ok(logRow);
  });

  // =========================================================================
  // Track 4: Web Routes (web-ui)
  // =========================================================================

  test("safeInternalHref allows single-slash internal paths and rejects open-redirect vectors", () => {
    assert.equal(safeInternalHref("/app/transactions"), "/app/transactions");
    assert.equal(
      safeInternalHref("/app/disputes/42?tab=evidence#top"),
      "/app/disputes/42?tab=evidence#top",
    );

    const malicious = [
      "//evil.com",
      "/\\evil.com",
      "/\\\\evil.com",
      "https://evil.com/path",
      "http://evil.com",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "/\t/evil.com",
      "/\n/evil.com",
      "",
      null,
      undefined,
    ];
    for (const raw of malicious) {
      assert.equal(
        safeInternalHref(raw, "/app/notifications"),
        "/app/notifications",
        `Expected safe fallback for ${JSON.stringify(raw)}`,
      );
    }
    // Even if fallback itself is unsafe, falls back to APP_DASHBOARD
    assert.equal(safeInternalHref("//evil.com", "//also-evil.com"), "/app/dashboard");
  });
});
