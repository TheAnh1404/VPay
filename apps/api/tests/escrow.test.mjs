import test, { after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import {
  ApiError,
  digest,
  now,
  secret,
  verifyMessage,
} from "../lib/common.mjs";
import { challenge, login } from "../lib/accounts.mjs";
import { all, closeDb, log, one, run } from "../lib/db.mjs";
import {
  accept,
  create,
  deal,
  details,
  edit,
  file,
  note,
  offeredTerms,
  preview,
  readFile,
} from "../lib/deals.mjs";
import { applyState, executeCancelRefund, prepare, reconcile, submit } from "../lib/payments.mjs";
import { label, carrier, nextCarrier, registerCarrierShipments } from "../lib/logistics.mjs";
import { processCarrierBookings } from "../lib/carrier-booking.mjs";
import { deliverAccountMail, deliverTransactionMail } from "../lib/mail.mjs";
import { handle } from "../lib/http.mjs";
import { tick } from "../lib/worker.mjs";

delete process.env.DATABASE_URL;
const testDir = mkdtempSync(join(tmpdir(), "vpay-test-"));
process.env.VPAY_DB = join(testDir, "test.sqlite");
after(async () => {
  await closeDb();
  rmSync(testDir, { recursive: true, force: true });
});
process.env.VPAY_LOGISTICS_SECRET = secret();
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
  const signChallenge = (message) => sign(
    null,
    Buffer.from(digest("Stellar Signed Message:\n" + message), "hex"),
    keys.privateKey,
  ).toString("base64");
  const c = await challenge(address);
  const signature = signChallenge(c.message);
  const session = await login({ id: c.id, signature });
  return {
    address,
    token: session.token,
    authenticated: now(),
    resolver: 0,
    disabled: 0,
    challenge: c,
    signature,
    signChallenge,
  };
}
const seller = await identity(),
  buyer = await identity(),
  other = await identity(),
  resolver = await identity(),
  administrator = await identity();
process.env.VPAY_ADMIN_ADDRESS = administrator.address;
await run("UPDATE users SET resolver=1 WHERE address=?", resolver.address);
resolver.resolver = 1;
const body = () => ({
  requestId: secret(),
  title: "Máy ảnh",
  description: "Thân máy",
  condition: "Đã qua sử dụng",
  commitments: "Đúng serial",
  returnTerms: "Trả đủ phụ kiện",
  amount: "9007199254740993",
  quantity: 1,
});
async function setup(join = true) {
  const t = await create(seller, body()),
    p = await preview(t.invitation);
  if (join) await accept(buyer, t.invitation, p);
  return { t, p, d: await deal(t.id) };
}
function escrow(d, phase = 1, revision = 1) {
  return {
    phase,
    revision,
    offer: {
      buyer: d.buyer,
      seller: d.seller,
      amount: BigInt(d.terms.amount),
      terms: Buffer.from(d.hash, "hex"),
      inspection: d.terms.inspection,
      ship_window: d.terms.ship_window,
      return_window: d.terms.return_window,
      fund_until: d.reserved_until,
    },
    since: now(),
    deadline: now() + d.terms.ship_window,
    buyer_share: 0n,
    resolver: null,
  };
}
function chainDouble() {
  return {
    contractId: "test-contract",
    operator: "test-coordinator",
    record: null,
    replies: new Map(),
    sent: [],
    async prepare(d, actor, action, data) {
      const hash = secret();
      return {
        xdr: "unsigned-" + hash,
        hash,
        expires: now() + 120,
        signed: actor === this.operator ? "worker-" + hash : null,
      };
    },
    verify(signed, row) {
      assert.equal(signed, "signed-" + row.hash);
    },
    async send(xdr) {
      this.sent.push(xdr);
      return { status: "PENDING" };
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
  };
}
async function funded() {
  const { d } = await setup(),
    chain = chainDouble(),
    provider = async () => chain;
  const intent = await prepare(
    buyer,
    d.id,
    { action: "fund", version: 1, hash: d.hash },
    provider,
  );
  chain.record = escrow(d);
  chain.replies.set(intent.hash, { status: "SUCCESS", ledger: 100 });
  await reconcile(d.id, chain);
  return { d: await deal(d.id), chain, provider };
}

async function linkedAccount(email, wallets, verified = true) {
  const response = await http("auth/register", null, {
    email, name: "Linked test account", password: "passphrase for linked account tests", acceptPolicy: true,
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get("set-cookie");
  const account = await one("SELECT id FROM accounts WHERE email=?", email);
  if (verified) await run("UPDATE accounts SET email_verified_at=? WHERE id=?", now(), account.id);
  for (const wallet of wallets)
    await run("INSERT INTO account_wallets(address,account_id) VALUES(?,?)", wallet.address, account.id);
  return { id: account.id, token: /^vpay_session=([a-f0-9]{64})/.exec(cookie)[1] };
}

function status(n) {
  return (err) => err instanceof ApiError && err.status === n;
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

function testEnv(t, values) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test("email accounts browse without a wallet and keep transactions for several verified wallets", async () => {
  const password = "an example passphrase for VPay";
  const tokenFrom = (response) => {
    const cookie = response.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly; SameSite=Strict/);
    return { token: /^vpay_session=([a-f0-9]{64})/.exec(cookie)[1] };
  };
  const register = async (email, name) => {
    const result = await http("auth/register", null, { email, name, password, acceptPolicy: true });
    assert.equal(result.status, 201);
    return tokenFrom(result);
  };
  const sellerWallet = await identity();
  const secondWallet = await identity();
  const buyerWallet = await identity();
  const sellerEmail = "seller-account@example.test";
  const buyerEmail = "buyer-account@example.test";
  const sellerAccount = await register(sellerEmail.toUpperCase(), "Cửa hàng VPay");
  const buyerAccount = await register(buyerEmail, "Người mua VPay");
  assert.equal((await http("auth/register", null, { email: sellerEmail, name: "Tên khác", password, acceptPolicy: true })).status, 409);
  assert.equal((await http("auth/login", null, { email: sellerEmail, password: "wrong passphrase for VPay" })).status, 401);
  const previousSellerSession = tokenFrom(await http("auth/login", null, { email: sellerEmail, password }));
  const pending = await (await http("me", sellerAccount)).json();
  assert.equal(pending.address, null);
  assert.equal(pending.email, sellerEmail);
  assert.equal(pending.name, "Cửa hàng VPay");
  assert.equal(pending.password_hash, undefined);
  assert.deepEqual(pending.wallets, []);
  assert.equal((await (await http("dashboard", sellerAccount)).json()).active, 0);
  for (const path of ["transactions", "notifications", "wallet/history"]) {
    assert.deepEqual(await (await http(path, sellerAccount)).json(), []);
  }
  assert.equal((await http("transactions", sellerAccount, body())).status, 403);
  assert.equal((await http("transactions", sellerAccount, { ...body(), walletAddress: sellerWallet.address })).status, 403);

  async function walletProof(account, wallet) {
    const response = await http("auth/wallet/challenge", account, { address: wallet.address });
    assert.equal(response.status, 200);
    const { id, message } = await response.json();
    return { id, signature: wallet.signChallenge(message) };
  }
  const sellerProof = await walletProof(sellerAccount, sellerWallet);
  assert.equal((await http("auth/verify", null, sellerProof)).status, 401);
  assert.equal((await http("auth/wallet/verify", buyerAccount, sellerProof)).status, 401);
  const sellerLink = await http("auth/wallet/verify", sellerAccount, sellerProof);
  assert.equal(sellerLink.status, 200);
  assert.equal(sellerLink.headers.get("set-cookie"), null);
  assert.equal((await (await http("me", previousSellerSession)).json()).address, null);
  assert.equal((await http("auth/wallet/verify", sellerAccount, sellerProof)).status, 401);
  assert.equal((await (await http("me", sellerWallet)).json()).email, undefined);

  const created = await http("transactions", sellerAccount, { ...body(), walletAddress: sellerWallet.address });
  assert.equal(created.status, 201);
  const { id, invitation } = await created.json();
  assert.equal((await deal(id)).seller, sellerWallet.address);
  const invite = `invites/${invitation}`;
  assert.equal((await (await http(invite)).json()).sellerName, "Cửa hàng VPay");
  assert.equal((await http(`transactions/${id}`, buyerAccount)).status, 403);

  const secondProof = await walletProof(sellerAccount, secondWallet);
  assert.equal((await http("auth/wallet/verify", sellerAccount, secondProof)).status, 200);
  const secondDeal = await http("transactions", previousSellerSession, { ...body(), walletAddress: secondWallet.address });
  assert.equal(secondDeal.status, 201);
  const { id: secondId } = await secondDeal.json();
  assert.equal((await deal(secondId)).seller, secondWallet.address);
  const sellerDetails = await (await http("me", sellerAccount)).json();
  assert.equal(sellerDetails.address, null);
  assert.deepEqual(sellerDetails.wallets, [sellerWallet.address, secondWallet.address].sort());
  const listed = await (await http("transactions?role=selling", previousSellerSession)).json();
  assert.deepEqual(listed.map((row) => row.id).sort(), [id, secondId].sort());
  assert.equal((await (await http("dashboard", sellerAccount)).json()).selling, 2);
  assert.equal((await http(`transactions/${id}`, previousSellerSession)).status, 200);
  assert.equal((await http(`transactions/${secondId}/invite`, sellerAccount, {})).status, 200);

  const occupied = await walletProof(buyerAccount, sellerWallet);
  assert.equal((await http("auth/wallet/verify", buyerAccount, occupied)).status, 409);
  const termsResponse = await http(`${invite}/terms`, buyerAccount);
  assert.equal(termsResponse.status, 200);
  const { hash, version } = await termsResponse.json();
  assert.equal((await http(`${invite}/accept`, buyerAccount, { hash, version })).status, 403);
  assert.equal((await http(`${invite}/accept`, sellerAccount, { hash, version, walletAddress: secondWallet.address })).status, 403);
  const buyerProof = await walletProof(buyerAccount, buyerWallet);
  assert.equal((await http("auth/wallet/verify", buyerAccount, buyerProof)).status, 200);
  const accepted = await http(`${invite}/accept`, buyerAccount, { hash, version, walletAddress: buyerWallet.address });
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).id, id);
  assert.equal((await deal(id)).buyer, buyerWallet.address);

  assert.equal((await http("auth/logout", buyerAccount, {})).status, 200);
  assert.equal((await http("me", buyerAccount)).status, 401);
  const returningBuyer = tokenFrom(await http("auth/login", null, { email: buyerEmail, password }));
  assert.equal((await (await http("me", returningBuyer)).json()).address, null);
  assert.equal((await http(`transactions/${id}`, returningBuyer)).status, 200);
  assert.equal((await (await http(`${invite}/terms`, returningBuyer)).json()).buyerWallet, buyerWallet.address);

  const adminAddress = process.env.VPAY_ADMIN_ADDRESS;
  try {
    process.env.VPAY_ADMIN_ADDRESS = sellerWallet.address;
    assert.equal((await (await http("me", sellerAccount)).json()).admin, false);
    assert.equal((await http("admin/users", sellerAccount)).status, 403);
    assert.equal((await http("admin/users", sellerWallet)).status, 200);
  } finally {
    process.env.VPAY_ADMIN_ADDRESS = adminAddress;
  }
});
test("case list keeps settled disputes scoped to parties and filters before pagination", async () => {
  const { d } = await funded();
  const ordinary = (await setup()).d;
  await applyState(d, { ledger: 101, escrow: escrow(d, 4, 2) });
  const rows = async (user, suffix) =>
    (await http("transactions?cases=1&" + suffix, user)).json();
  assert.deepEqual(
    (await rows(buyer, "role=buying&id=" + d.id)).map((row) => row.id),
    [d.id],
  );
  assert.deepEqual(await rows(seller, "id=" + ordinary.id), []);
  await applyState(await deal(d.id), { ledger: 102, escrow: escrow(d, 8, 3) });
  assert.deepEqual(
    (await rows(seller, "role=selling&phase=Released&id=" + d.id + "&limit=1")).map(
      (row) => row.id,
    ),
    [d.id],
  );
  assert.deepEqual(await rows(other, "id=" + d.id), []);
});
test("SEP-53 published vector, single-use login and cross-origin request rejection", async () => {
  assert(
    verifyMessage(
      "GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L",
      "Hello, World!",
      "fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA==",
    ),
  );
  await assert.rejects(
    () => login({ id: buyer.challenge.id, signature: buyer.signature }),
    status(401),
  );
  assert.equal((await http("me", null)).status, 401);
  assert.equal(
    (await http("me", buyer, { name: "x" }, { origin: "https://example.org" }))
      .status,
    403,
  );
});
test("guest preview, versioned acceptance, unique reservation, cancel and invite rotation", async () => {
  const b = body(),
    t = await create(seller, b);
  assert.deepEqual(await create(seller, b), t);
  const p = await preview(t.invitation);
  assert(!("buyer" in p || "seller" in p));
  assert.equal((await http(`transactions/${t.id}/invite`, seller)).status, 200);
  assert.equal((await http(`transactions/${t.id}/invite`, other)).status, 403);
  await assert.rejects(() => details(other, t.id), status(403));
  await edit(seller, t.id, "terms", { ...b, title: "Phiên bản 2", version: 1 });
  await assert.rejects(() => accept(buyer, t.invitation, p), status(409));
  const current = await preview(t.invitation);
  await accept(buyer, t.invitation, current);
  await accept(buyer, t.invitation, current);
  assert.equal((await http(`transactions/${t.id}/invite`, buyer)).status, 403);
  assert.equal((await (await http(`transactions/${t.id}/invite`, seller)).json()).invitation, t.invitation);
  assert.equal((await deal(t.id)).buyer, buyer.address);
  assert.equal("invite_token" in (await details(buyer, t.id)), false);
  await run("UPDATE deals SET invite_token=NULL WHERE id=?", t.id);
  assert.equal((await (await http(`transactions/${t.id}/invite`, seller)).json()).invitation, t.invitation);
  await assert.rejects(() => accept(other, t.invitation, current), status(409));
  assert.equal(
    (await all("SELECT * FROM acceptances WHERE deal=?", t.id)).length,
    1,
  );
  await edit(buyer, t.id, "leave", {});
  const fresh = await edit(seller, t.id, "invite", {});
  assert.equal((await (await http(`transactions/${t.id}/invite`, seller)).json()).invitation, fresh.invitation);
  await assert.rejects(() => preview(t.invitation), status(404));
  await accept(other, fresh.invitation, current);
  await run("UPDATE deals SET invite_token=NULL WHERE id=?", t.id);
  assert.equal((await (await http(`transactions/${t.id}/invite`, seller)).json()).requiresOriginalLink, true);
  const restore = `transactions/${t.id}/invite/restore`;
  assert.equal((await http(restore, other, { invitation: fresh.invitation })).status, 403);
  assert.equal((await http(restore, seller, { invitation: t.invitation })).status, 409);
  assert.equal((await http(restore, seller, { invitation: fresh.invitation })).status, 200);
  assert.equal((await deal(t.id)).buyer, other.address);
  await edit(seller, t.id, "cancel", {});
  assert.equal((await deal(t.id)).phase, "Cancelled");
  assert.equal(
    (await one("SELECT count(*) AS n FROM intents WHERE deal=?", t.id)).n,
    0,
  );
});

test("pilot funnel counts opened orders once and keeps the reservation stage", async () => {
  const { t } = await setup();
  const path = `invites/${t.invitation}/opened`;
  const overview = async () => (await (await http("admin/dashboard", administrator)).json()).pilotFunnel;
  const prior = await overview();
  await http(path, seller, {});
  assert.deepEqual(await overview(), prior);
  assert.equal((await http(path, null, {})).status, 202);
  assert.equal((await http(path, null, {})).status, 202);
  const result = await overview();
  assert.equal(result.opened, prior.opened + 1);
  assert.equal(result.reserved, prior.reserved + 1);
  assert.equal(result.signed, prior.signed);
  assert.equal(result.confirmed, prior.confirmed);
});

test("email links have a single purpose and reset revokes previous sessions", async (t) => {
  const relay = "https://mail.example.test/jobs";
  testEnv(t, {
    VPAY_MAIL_RELAY_URL: relay,
    VPAY_MAIL_RELAY_TOKEN: secret(),
    VPAY_EMAIL_TOKEN_SECRET: secret(),
  });
  const messages = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), relay);
    assert.equal(options.headers.Authorization, "Bearer " + process.env.VPAY_MAIL_RELAY_TOKEN);
    messages.push(JSON.parse(options.body));
    return new Response(null, { status: 202 });
  });
  const email = "recovery@example.test";
  const password = "original password for this test";
  const register = await http("auth/register", null, { email, name: "Mail Test", password, acceptPolicy: true });
  assert.equal(register.status, 201);
  const session = { token: register.headers.get("set-cookie").split(";")[0].split("=")[1] };
  assert.equal((await (await http("me", session)).json()).emailVerified, false);
  const open = async () => deliverAccountMail("https://vpay.example.test");
  await open();
  await open();
  assert.equal(messages.length, 1);
  const tokenOf = (item) => new URLSearchParams(new URL(item.text.split("\n")[1]).hash.slice(1)).get("token");
  const verify = tokenOf(messages[0]);
  assert.equal((await http("auth/password/reset", null, { token: verify, password })).status, 400);
  assert.equal((await http("auth/email/verify", null, { token: verify })).status, 200);
  assert.equal((await http("auth/email/verify", null, { token: verify })).status, 400);
  assert.equal((await (await http("me", session)).json()).emailVerified, true);
  const request = await http("auth/password/request", null, { email });
  const unknown = await http("auth/password/request", null, { email: "unknown@example.test" });
  assert.equal(request.status, 202);
  assert.deepEqual(await request.json(), await unknown.json());
  await open();
  assert.equal(messages.length, 2);
  const token = tokenOf(messages[1]);
  const character = "\u{1F31F}";
  assert.equal((await http("auth/password/reset", null, { token, password: character.repeat(8) })).status, 400);
  const newPassword = character.repeat(9);
  assert.equal((await http("auth/password/reset", null, { token, password: newPassword })).status, 200);
  assert.equal((await http("auth/password/reset", null, { token, password: newPassword })).status, 400);
  assert.equal((await http("me", session)).status, 401);
  assert.equal((await http("auth/login", null, { email, password })).status, 401);
  const loginWithReset = await http("auth/login", null, { email, password: newPassword });
  assert.equal(loginWithReset.status, 200);
  const current = { token: loginWithReset.headers.get("set-cookie").split(";")[0].split("=")[1] };
  const nextEmail = "new-recovery@example.test";
  assert.equal((await http("auth/email/change", current, { email: nextEmail, currentPassword: newPassword })).status, 202);
  assert.equal((await (await http("me", current)).json()).email, email);
  await open();
  assert.equal(messages.length, 3);
  assert.equal(messages[2].to, nextEmail);
  const changeToken = tokenOf(messages[2]);
  assert.equal((await http("auth/email/verify", null, { token: changeToken })).status, 400);
  assert.equal((await http("auth/email/change/confirm", null, { token: changeToken })).status, 200);
  assert.equal((await http("auth/email/change/confirm", null, { token: changeToken })).status, 400);
  assert.equal((await http("me", current)).status, 401);
  assert.equal((await http("auth/login", null, { email, password: newPassword })).status, 401);
  assert.equal((await http("auth/login", null, { email: nextEmail, password: newPassword })).status, 200);
});
test("pending signature freezes terms, simulation racing an edit never returns funding permission", async () => {
  const { d } = await setup();
  const chain = chainDouble();
  const original = chain.prepare;
  chain.prepare = async (...args) => {
    await edit(seller, d.id, "terms", { ...body(), version: 1 });
    return original.apply(chain, args);
  };
  await assert.rejects(
    prepare(
      buyer,
      d.id,
      { action: "fund", hash: d.hash, version: 1 },
      async () => chain,
    ),
    status(409),
  );
  assert.equal((await deal(d.id)).phase, "AwaitingBuyer");
  assert.equal(
    (await one("SELECT count(*) AS n FROM intents WHERE deal=?", d.id)).n,
    0,
  );
});
test("RPC timeout retains one signed envelope and deduplicates confirmed financial history", async () => {
  const { d } = await setup(),
    chain = chainDouble(),
    provider = async () => chain,
    cmd = { action: "fund", version: 1, hash: d.hash };
  const intent = await prepare(buyer, d.id, cmd, provider);
  assert.equal((await prepare(buyer, d.id, cmd, provider)).hash, intent.hash);
  await assert.rejects(() => edit(seller, d.id, "cancel", {}), status(409));
  await assert.rejects(
    () => label(seller, d.id, { leg: "outbound", tracking: "TEST-123" }),
    status(409),
  );
  chain.send = async () => {
    throw Error("timeout");
  };
  const signedXdr = "signed-" + intent.hash;
  assert.equal(
    (await submit(buyer, d.id, { hash: intent.hash, signedXdr }, provider))
      .status,
    "Submitted",
  );
  assert.equal(
    (await one("SELECT signed FROM intents WHERE hash=?", intent.hash)).signed,
    signedXdr,
  );
  assert.equal((await deal(d.id)).phase, "Processing");
  chain.record = escrow(d);
  chain.replies.set(intent.hash, { status: "SUCCESS", ledger: 100 });
  await reconcile(d.id, chain);
  await reconcile(d.id, chain);
  assert.equal((await deal(d.id)).phase, "Funded");
  assert.equal(
    (
      await all(
        "SELECT * FROM events WHERE deal=? AND kind='EscrowConfirmed'",
        d.id,
      )
    ).length,
    1,
  );
  assert.equal((await deal(d.id)).terms.amount, "9007199254740993");
});

test("settlement waits for payout balances and only the recipient can claim pending funds", async () => {
  const { d, chain, provider } = await funded();
  const buyerShare = 500n;
  chain.record = { ...escrow(d, 10, 2), buyer_share: buyerShare, deadline: 0 };
  await reconcile(d.id, chain);
  let view = (await details(buyer, d.id)).financial;
  assert.equal(view.allocatedBuyerMinor, "500");
  assert.equal(view.paidBuyerMinor, "0");
  assert.equal(view.payoutCheckedLedger, null);

  let payout = { buyer: "500", seller: "0", ledger: 101 };
  chain.unclaimed = async () => payout;
  await reconcile(d.id, chain);
  view = (await details(buyer, d.id)).financial;
  assert.equal(view.buyerUnclaimedMinor, "500");
  assert.equal(view.paidSellerMinor, (BigInt(d.terms.amount) - buyerShare).toString());
  await assert.rejects(prepare(other, d.id, { action: "claim" }, provider), status(403));
  await assert.rejects(prepare(seller, d.id, { action: "claim" }, provider), status(409));
  const intent = await prepare(buyer, d.id, { action: "claim" }, provider);
  assert.equal((await prepare(buyer, d.id, { action: "claim" }, provider)).hash, intent.hash);
  await submit(buyer, d.id, { hash: intent.hash, signedXdr: "signed-" + intent.hash }, provider);
  payout = { buyer: "0", seller: "0", ledger: 102 };
  chain.replies.set(intent.hash, { status: "SUCCESS", ledger: 102 });
  chain.state = async () => ({ ledger: 102, escrow: chain.record, liveUntil: 150000 });
  await reconcile(d.id, chain);
  view = (await details(buyer, d.id)).financial;
  assert.equal(view.paidBuyerMinor, "500");
  assert.equal(view.buyerUnclaimedMinor, "0");
  assert.equal((await one("SELECT status FROM intents WHERE hash=?", intent.hash)).status, "Confirmed");
  await assert.rejects(prepare(buyer, d.id, { action: "claim" }, provider), status(409));
});

test("registration records consent and password changes revoke all previous email sessions", async () => {
  const input = { email: "password-change@example.test", name: "Password Test", password: "abcdefghi" };
  assert.equal((await http("auth/register", null, input)).status, 400);
  assert.equal((await http("auth/register", null, { ...input, acceptPolicy: true, password: "abcdefgh" })).status, 400);
  const signedUp = await http("auth/register", null, { ...input, acceptPolicy: true });
  assert.equal(signedUp.status, 201);
  const token = (res) => ({ token: res.headers.get("set-cookie").split(";")[0].split("=")[1] });
  const previous = token(signedUp);
  const consent = await one("SELECT policy_version,policy_accepted_at FROM accounts WHERE email=?", input.email);
  assert.equal(consent.policy_version, "testnet-1");
  assert.ok(consent.policy_accepted_at > 0);
  const password = "a".repeat(257);
  assert.equal((await http("auth/password/change", previous, { currentPassword: input.password, password: "abcdefgh" })).status, 400);
  const invalid = await http("auth/password/change", previous, { currentPassword: password, password: input.password });
  assert.equal(invalid.status, 401);
  const changed = await http("auth/password/change", previous, { currentPassword: input.password, password });
  assert.equal(changed.status, 200);
  assert.equal((await http("me", previous)).status, 401);
  assert.equal((await http("me", token(changed))).status, 200);
  assert.equal((await http("auth/login", null, input)).status, 401);
  assert.equal((await http("auth/login", null, { ...input, password })).status, 200);
});

test("identity status comes only from the configured relay and stays scoped to the account", async (t) => {
  const keys = ["VPAY_IDENTITY_RELAY_URL", "VPAY_IDENTITY_RELAY_TOKEN", "VPAY_IDENTITY_HOSTED_ORIGIN"];
  const previous = keys.map((key) => process.env[key]);
  t.after(() => keys.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  const email = "identity-test@example.test";
  const registered = await http("auth/register", null, {
    email, name: "Identity Test", password: "long password for identity checks", acceptPolicy: true,
  });
  const user = { token: registered.headers.get("set-cookie").split(";")[0].split("=")[1] };
  const relay = "https://identity-api.example.test/relay";
  process.env.VPAY_IDENTITY_RELAY_URL = relay;
  process.env.VPAY_IDENTITY_RELAY_TOKEN = secret();
  process.env.VPAY_IDENTITY_HOSTED_ORIGIN = "https://identity.example.test";
  assert.equal((await http("identity", buyer)).status, 403);
  assert.equal((await http("identity/start", user, {})).status, 403);
  await run("UPDATE accounts SET email_verified_at=? WHERE email=?", now(), email);
  let providerStatus = "REJECTED";
  let hostedURL = "https://different.example.test";
  const references = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), relay);
    assert.equal(options.headers.Authorization, "Bearer " + process.env.VPAY_IDENTITY_RELAY_TOKEN);
    const request = JSON.parse(options.body);
    assert.equal(request.email, undefined);
    if (request.action === "start") {
      references.push(request.reference);
      return Response.json({ reference: request.reference, url: hostedURL });
    }
    return Response.json({ reference: request.reference, status: providerStatus });
  });
  assert.equal((await http("identity/start", user, {})).status, 503);
  hostedURL = "https://identity.example.test/start";
  assert.equal((await (await http("identity/start", user, {})).json()).url, hostedURL);
  assert.equal(references[0], references[1]);
  assert.equal((await (await http("identity/refresh", user, { status: "VERIFIED" })).json()).status, "REJECTED");
  await http("identity/start", user, {});
  assert.notEqual(references[1], references[2]);
  providerStatus = "VERIFIED";
  assert.equal((await (await http("identity/refresh", user, {})).json()).status, "VERIFIED");
  assert.equal((await http("admin/identity", user)).status, 403);
});

test("a return address is shared only with the parties and freezes after declaration", async () => {
  const { d, chain } = await funded();
  chain.record = { ...escrow(d, 5, 2), deadline: now() + 3600 };
  await reconcile(d.id, chain);
  const data = { recipient: "Test Recipient", address: "Private return address", phone: "0900123456" };
  assert.equal((await http(`transactions/${d.id}/return-delivery`, buyer, data)).status, 403);
  assert.equal((await http(`transactions/${d.id}/return-delivery`, seller, data)).status, 200);
  assert.deepEqual((await details(buyer, d.id)).returnDelivery, data);
  assert.equal((await deal(d.id)).return_delivery, undefined);
  await assert.rejects(details(other, d.id), status(403));
  const event = await one("SELECT body FROM events WHERE deal=? AND kind='ReturnDeliveryUpdated'", d.id);
  assert.equal(event.body.includes(data.address), false);
  await label(buyer, d.id, { leg: "return", tracking: "RETURN-ADDRESS-TEST" });
  assert.equal((await http(`transactions/${d.id}/return-delivery`, seller, data)).status, 409);
});

test("prospective buyers can request a change without taking a reservation", async () => {
  const { t, d } = await setup(false);
  const request = `invites/${t.invitation}/terms-request`;
  const body = { version: d.version, content: "Vui lòng ghi rõ phụ kiện đi kèm." };
  assert.equal((await http(request, null, body)).status, 401);
  assert.equal((await http(request, seller, body)).status, 403);
  assert.equal((await http(request, buyer, { ...body, version: d.version + 1 })).status, 409);
  assert.equal((await http(request, buyer, body)).status, 201);
  assert.equal((await http(request, buyer, body)).status, 409);
  assert.equal((await deal(d.id)).buyer, null);
  assert.ok((await (await http("notifications", seller)).json()).some((event) => event.kind === "TermsChangeRequested" && event.deal === d.id));
  await accept(other, t.invitation, { ...d, version: d.version, hash: d.hash });
  assert.equal((await details(other, d.id)).history.some((event) => event.kind === "TermsChangeRequested"), false);
});

test("an invite shares only explicitly labeled product files after sign-in", async () => {
  const { t, d } = await setup(false);
  const base64 = Buffer.from("%PDF-1.7\ntest catalogue").toString("base64");
  const shared = await file(seller, d.id, { name: "catalogue.pdf", type: "application/pdf", base64, purpose: "product" });
  const privateFile = await file(seller, d.id, { name: "internal.pdf", type: "application/pdf", base64 });
  const invite = `invites/${t.invitation}`;
  assert.equal((await (await http(invite)).json()).productFiles, undefined);
  assert.deepEqual((await (await http(invite + "/terms", buyer)).json()).productFiles.map((product) => product.id), [shared.id]);
  assert.equal((await http(invite + "/products/" + shared.id)).status, 401);
  assert.equal((await http(invite + "/products/" + shared.id, buyer)).status, 200);
  assert.equal((await http(invite + "/products/" + privateFile.id, buyer)).status, 404);
  await edit(seller, d.id, "invite", {});
  assert.equal((await http(invite + "/products/" + shared.id, buyer)).status, 404);
});

test("targeted invitations require the chosen account's verified email", async () => {
  const { d } = await setup(false);
  const email = "chosen-recipient@example.test";
  const { invitation } = await edit(seller, d.id, "invite", { targetEmail: email.toUpperCase() });
  const path = `invites/${invitation}`;
  const registered = await http("auth/register", null, {
    email, name: "Chosen Buyer", password: "password for chosen recipient", acceptPolicy: true,
  });
  const chosen = { token: registered.headers.get("set-cookie").split(";")[0].split("=")[1] };
  assert.equal((await http(path)).status, 200);
  assert.equal((await http(path + "/terms", chosen)).status, 403);
  assert.equal((await http(path + "/terms", other)).status, 403);
  assert.equal((await http(path + "/accept", other, { version: d.version, hash: d.hash })).status, 403);
  await run("UPDATE accounts SET email_verified_at=? WHERE email=?", now(), email);
  assert.equal((await http(path + "/terms", chosen)).status, 200);
  assert.equal((await http(path + "/terms", seller)).status, 200);
  assert.equal((await deal(d.id)).invite_email_hash, undefined);
});

test("support reports are private and only staff can publish progress", async (t) => {
  const previousAdmin = process.env.VPAY_ADMIN_ADDRESS;
  process.env.VPAY_ADMIN_ADDRESS = administrator.address;
  t.after(() => {
    if (previousAdmin === undefined) delete process.env.VPAY_ADMIN_ADDRESS;
    else process.env.VPAY_ADMIN_ADDRESS = previousAdmin;
  });
  const { d } = await setup();
  const requestId = "a011fc42-8fbc-4cae-894a-45fdec4fe7b2";
  const body = { requestId, deal: d.id, category: "RISK", subject: "Kiểm tra giao nhận", description: "Cần xác minh vận đơn." };
  assert.equal((await http("support", other, body)).status, 403);
  assert.equal((await http("support", buyer, body)).status, 201);
  assert.equal((await http("support", buyer, body)).status, 201);
  const endpoint = `admin/support/${requestId}`;
  const update = { status: "RESOLVED", message: "Đã ghi nhận kết quả tra soát." };
  assert.equal((await http(endpoint, buyer, update)).status, 403);
  assert.equal((await http(endpoint, administrator, update)).status, 200);
  assert.equal((await http(endpoint, administrator, update)).status, 409);
  const requests = await (await http("support", buyer)).json();
  const ticket = requests.find((row) => row.id === requestId);
  assert.equal(ticket.status, "RESOLVED");
  assert.equal(ticket.updates[0].message, update.message);
  assert.equal((await (await http("support", seller)).json()).some((row) => row.id === requestId), false);
  assert.equal((await deal(d.id)).phase, "Reserved");
});

test("ledger beyond reservation cutoff required before buyer can be replaced", async () => {
  const { d, t, p } = await setup(),
    chain = chainDouble();
  const intent = await prepare(
    buyer,
    d.id,
    { action: "fund", version: 1, hash: d.hash },
    async () => chain,
  );
  chain.replies.set(intent.hash, {
    status: "FAILED",
    ledger: 90,
    latestLedger: 99,
    latestLedgerCloseTime: d.reserved_until - 1,
  });
  await reconcile(d.id, chain);
  assert.equal((await deal(d.id)).phase, "Processing");
  chain.replies.set(intent.hash, {
    status: "FAILED",
    ledger: 90,
    latestLedger: 101,
    latestLedgerCloseTime: d.reserved_until,
  });
  await reconcile(d.id, chain);
  assert.equal((await deal(d.id)).phase, "Processing");
  chain.replies.set(intent.hash, {
    status: "FAILED",
    ledger: 90,
    latestLedger: 100,
    latestLedgerCloseTime: d.reserved_until,
  });
  await reconcile(d.id, chain);
  assert.equal((await deal(d.id)).phase, "AwaitingBuyer");
  assert.equal((await accept(other, t.invitation, p)).buyer, other.address);
});
test("carrier signature, binding, event ordering and replay", async () => {
  const { d } = await funded();
  const shipment = await label(seller, d.id, {
    leg: "outbound",
    tracking: "SIM-" + secret().slice(0, 12),
  });
  const at = now(),
    time = String(at);
  function webhook(kind, id, body = {}) {
    const b = {
      eventId: id,
      deal: d.id,
      leg: "outbound",
      tracking: shipment.tracking,
      binding: shipment.binding,
      sender: d.seller,
      recipient: d.buyer,
      kind,
      at,
      ...body,
    };
    const signature = createHmac("sha256", process.env.VPAY_LOGISTICS_SECRET)
      .update(time + "." + JSON.stringify(Object.values(b)))
      .digest("hex");
    return carrier(
      b,
      new Headers({ "x-vpay-time": time, "x-vpay-signature": signature }),
    );
  }
  await assert.rejects(
    () => webhook("Delivered", "mismatch", { recipient: other.address }),
    status(409),
  );
  assert.equal((await webhook("Delivered", "delivery")).status, "Queued");
  assert.equal(await nextCarrier(d), undefined);
  await webhook("Accepted", "handover");
  await webhook("Accepted", "handover");
  await assert.rejects(() => webhook("Lost", "handover"), status(409));
  assert.equal((await nextCarrier(d)).action, "shipped");
  assert.equal(
    (await all("SELECT * FROM carrier_events WHERE deal=?", d.id)).length,
    2,
  );
});
test("carrier relay registers once and only its signed events can update the shipment", async (t) => {
  const relay = "https://carrier.example.test/shipments";
  testEnv(t, {
    VPAY_CARRIER_RELAY_URL: relay,
    VPAY_CARRIER_RELAY_TOKEN: secret(),
    VPAY_CARRIER_WEBHOOK_SECRET: secret(),
  });
  const { d } = await funded();
  const shipment = await label(seller, d.id, { leg: "outbound", tracking: "RELAY-" + secret().slice(0, 12) });
  assert.equal(shipment.provider, "relay");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), relay);
    assert.equal(options.headers["Idempotency-Key"], shipment.binding);
    calls.push(JSON.parse(options.body));
    return new Response(null, { status: 202 });
  });
  await registerCarrierShipments();
  await registerCarrierShipments();
  assert.equal(calls.length, 1);
  const job = calls[0];
  const event = {
    eventId: secret(), deal: job.deal, leg: job.leg, tracking: job.tracking,
    binding: job.binding, sender: job.sender, recipient: job.recipient,
    kind: "Accepted", at: now(),
  };
  const headers = (key) => ({
    "x-vpay-time": String(event.at),
    "x-vpay-signature": createHmac("sha256", key).update(
      event.at + "." + JSON.stringify(Object.values(event)),
    ).digest("hex"),
  });
  assert.equal((await http("logistics/webhook", null, event, headers(process.env.VPAY_LOGISTICS_SECRET))).status, 409);
  assert.equal((await http("logistics/carrier", null, event, headers(process.env.VPAY_LOGISTICS_SECRET))).status, 401);
  const accepted = await http("logistics/carrier", null, event, headers(process.env.VPAY_CARRIER_WEBHOOK_SECRET));
  assert.equal(accepted.status, 202);
  assert.equal((await nextCarrier(d)).action, "shipped");
});

test("carrier booking binds the selected quote and recovers an uncertain booking without duplicate charges", async (t) => {
  const relay = "https://carrier-booking.example.test/outbound";
  testEnv(t, {
    VPAY_CARRIER_BOOKING_URL: relay,
    VPAY_CARRIER_RELAY_TOKEN: secret(),
    VPAY_CARRIER_WEBHOOK_SECRET: secret(),
  });
  const { d, chain } = await funded();
  const path = `transactions/${d.id}`;
  const delivery = {
    sender: { name: "Sender", address: "Origin Address", phone: "0900000000" },
    recipient: { name: "Recipient", address: "Destination Address", phone: "0988000000" },
    weightGrams: 500,
    shareContact: true,
  };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), relay);
    const input = JSON.parse(options.body);
    calls.push({ ...input, key: options.headers["Idempotency-Key"] });
    if (input.action === "quote") {
      assert.deepEqual(input.recipient, delivery.recipient);
      return Response.json({ offers: [
        { reference: "carrier-locked-quote", carrier: "Carrier", service: "Standard", priceVnd: "26000", expires: now() + 600 },
        { reference: "carrier-other-quote", carrier: "Carrier", service: "Express", priceVnd: "52000", expires: now() + 600 },
      ] });
    }
    assert.equal(input.priceVnd, "26000");
    assert.equal(input.quote, "carrier-locked-quote");
    assert.equal(input.sender, seller.address);
    assert.equal(input.recipient, buyer.address);
    if (input.action === "book") throw Error("carrier timed out after accepting the request");
    assert.equal(input.action, "lookup");
    return Response.json({ quote: input.quote, state: "BOOKED", tracking: "BOOKED-LABEL-0001", priceVnd: "26000" });
  });
  assert.equal((await http(path + "/carrier-quote", buyer, delivery)).status, 403);
  assert.equal((await http(path + "/carrier-quote", seller, { ...delivery, shareContact: false })).status, 400);
  const { offers } = await (await http(path + "/carrier-quote", seller, delivery)).json();
  assert.equal(offers[0].reference, undefined);
  const input = { offerId: offers[0].id, confirm: true };
  const first = await (await http(path + "/carrier-booking", seller, input)).json();
  assert.equal(first.state, "PENDING");
  assert.equal((await (await http(path + "/carrier-booking", seller, input)).json()).id, first.id);
  assert.equal((await http(path + "/carrier-booking", seller, { ...input, offerId: offers[1].id })).status, 409);
  assert.equal((await http(path + "/shipment", seller, { leg: "outbound", tracking: "CANNOT-SUPERSEDE" })).status, 409);
  await processCarrierBookings();
  assert.equal(calls.at(-1).action, "book");
  const bookingKey = calls.at(-1).key;
  chain.record = { ...chain.record, phase: 11, revision: 2 };
  await reconcile(d.id, chain);
  await run("UPDATE carrier_booking_requests SET next_attempt=? WHERE id=?", now(), first.id);
  await processCarrierBookings();
  assert.equal(calls.at(-1).key, bookingKey);
  const shipment = (await details(seller, d.id)).shipments[0];
  assert.equal(shipment.status, "Declared");
  assert.equal(shipment.tracking, "BOOKED-LABEL-0001");
  assert.equal((await deal(d.id)).phase, "CancelPending");
  assert.ok(await one("SELECT 1 FROM alerts WHERE deal=? AND kind='CarrierBookingStateChanged'", d.id));
});

test("evidence is private, hashed and append-only; admin cannot approve a verdict", async () => {
  const { d, chain } = await funded(),
    buf = Buffer.from("255044462d312e37", "hex");
  const f = await file(seller, d.id, {
    base64: buf.toString("base64"),
    name: "receipt.pdf",
    type: "application/pdf",
  });
  assert.equal(f.hash, digest(buf));
  await assert.rejects(() => readFile(other, d.id, f.id), status(403));
  assert.deepEqual(
    Buffer.from(await (await readFile(buyer, d.id, f.id)).arrayBuffer()),
    buf,
  );
  chain.record = { ...escrow(d, 4, 2), resolver: resolver.address };
  await reconcile(d.id, chain);
  const b = {
    action: "decide",
    rationale: "Inspection",
    buyerShare: "3",
    revision: 2,
    needsReturn: true,
  };
  const r = await http("transactions/" + d.id + "/prepare", administrator, b);
  assert.equal(r.status, 403);
  assert(await one("SELECT id FROM events WHERE deal=? AND kind='Denied'", d.id));
  assert.equal(
    (await prepare(resolver, d.id, b, async () => chain)).status,
    "Prepared",
  );
  await assert.rejects(
    () =>
      applyState(deal(d.id), {
        ledger: 100,
        escrow: {
          ...chain.record,
          offer: { ...chain.record.offer, amount: 3n },
        },
      }),
    status(409),
  );
});
test("worker sends deadline reminders to the responsible party without duplicates", async () => {
  const { d, chain } = await funded();
  const deadline = now() + 3600;
  chain.record = { ...escrow(d, 3, 2), deadline };
  await reconcile(d.id, chain);
  await run("UPDATE deals SET next_check=?", now() + 999);
  await tick(async () => chain);
  await tick(async () => chain);
  const reminders = async (user) => (await (await http("notifications", user)).json())
    .filter((event) => event.deal === d.id && event.kind === "DeadlineReminder");
  const received = await reminders(buyer);
  assert.equal(received.length, 1);
  assert.equal(JSON.parse(received[0].body).deadline, deadline);
  assert.equal((await reminders(seller)).length, 0);
});

test("transaction email respects verified opt-in, recipient scope and a stable retry key", async (t) => {
  const config = {
    VPAY_MAIL_RELAY_URL: "https://transaction-mail.example.test",
    VPAY_MAIL_RELAY_TOKEN: secret(),
    VPAY_EMAIL_TOKEN_SECRET: secret(),
  };
  const previous = Object.fromEntries(Object.keys(config).map((key) => [key, process.env[key]]));
  t.after(() => Object.entries(previous).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }));
  Object.assign(process.env, config);
  const buyerWallet = await identity();
  const sellerWallet = await identity();
  const buyerEmail = "buyer-notices@example.test";
  const sellerEmail = "seller-notices@example.test";
  const buying = await linkedAccount(buyerEmail, [buyerWallet]);
  const selling = await linkedAccount(sellerEmail, [sellerWallet], false);
  assert.equal((await http("notification-preferences", selling, { updates: true, deadlines: true })).status, 409);
  await run("UPDATE accounts SET email_verified_at=? WHERE id=?", now(), selling.id);
  for (const account of [buying, selling])
    assert.equal((await http("notification-preferences", account, { updates: true, deadlines: true })).status, 200);
  const { id, invitation } = await create(sellerWallet, body());
  await accept(buyerWallet, invitation, await preview(invitation));
  const deadline = now() + 1000;
  await run("UPDATE deals SET phase='Inspecting',deadline=? WHERE id=?", deadline, id);
  await log(id, "stellar", "EscrowConfirmed", { phase: "Inspecting", previousPhase: "Shipped" });
  await log(id, "stellar", "EscrowConfirmed", { phase: "Inspecting", previousPhase: "Inspecting" });
  await log(id, buyerWallet.address, "DeadlineReminder", { phase: "Inspecting", deadline }, "recipient");

  const sent = [];
  let rejectReminder = true;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(String(url), config.VPAY_MAIL_RELAY_URL + "/");
    const message = JSON.parse(options.body);
    sent.push({ ...message, key: options.headers["Idempotency-Key"] });
    if (message.subject.includes("Nhắc") && rejectReminder) {
      rejectReminder = false;
      return new Response(null, { status: 503 });
    }
    return new Response(null, { status: 202 });
  });
  await deliverTransactionMail("https://vpay.example.test");
  assert.equal(sent.length, 3);
  assert.equal(sent.filter((mail) => mail.to === sellerEmail).length, 1);
  const reminder = sent.find((mail) => mail.subject.includes("Nhắc"));
  assert.equal(reminder.to, buyerEmail);
  await run("UPDATE transaction_mail SET next_attempt=? WHERE id=?", now(), reminder.key);
  await Promise.all([deliverTransactionMail("https://vpay.example.test"), deliverTransactionMail("https://vpay.example.test")]);
  assert.equal(sent.filter((mail) => mail.key === reminder.key).length, 2);
  await log(id, "stellar", "EscrowConfirmed", { phase: "Released", previousPhase: "Inspecting" });
  assert.equal((await http("notification-preferences", selling, { updates: false, deadlines: false })).status, 200);
  await deliverTransactionMail("https://vpay.example.test");
  assert.equal(sent.filter((mail) => mail.to === sellerEmail).length, 1);
  assert.match(sent.at(-1).text, /xác nhận phân bổ/);
  assert.ok(sent.every((mail) => mail.text.includes(`/app/transactions/${id}`)));
});

test("seller report is wallet-scoped and counts only verified proceeds as received", async () => {
  const wallet = await identity();
  const outsider = await identity();
  const { id, invitation } = await create(wallet, body());
  await accept(buyer, invitation, await preview(invitation));
  const order = await deal(id);
  await run(
    "UPDATE deals SET phase='Split',revision=3,buyer_share=?,seller_unclaimed_minor=?,buyer_unclaimed_minor=?,payout_checked_ledger=? WHERE id=?",
    "300", "500", "0", 2322, id,
  );
  const start = now() - 300;
  for (const [revision, phase, at] of [[1, "Funded", start], [2, "Disputed", start + 20], [3, "Split", start + 250]])
    await run("INSERT INTO chain_receipts(deal,revision,phase,hash,ledger,at) VALUES(?,?,?,?,?,?)", id, revision, phase, secret(), 200 + revision, at);
  const report = await (await http("seller/report", wallet)).json();
  assert.equal(report.completed, 1);
  assert.equal(report.disputed, 1);
  assert.equal(report.averageSettlementSeconds, 250);
  assert.equal(report.assets[0].receivedMinor, (BigInt(order.terms.amount) - 800n).toString());
  assert.equal(report.assets[0].unclaimedMinor, "500");
  assert.equal((await (await http("seller/report", outsider)).json()).total, 0);
  assert.equal((await http("admin/report", outsider)).status, 403);
});

test("account restriction covers multiple wallets and preserves actions on existing escrow", async () => {
  const first = await identity();
  const second = await identity();
  const account = await linkedAccount("restricted-trading@example.test", [first, second]);
  const { id, invitation } = await create(seller, body());
  await accept(first, invitation, await preview(invitation));
  const order = await deal(id);
  const chain = chainDouble();
  await prepare(first, id, { action: "fund", version: 1, hash: order.hash }, async () => chain);
  chain.record = escrow(order);
  await reconcile(id, chain);
  const lock = { restricted: true, reason: "Rà soát giao dịch mới" };
  assert.equal((await http(`admin/accounts/${account.id}`, other, lock)).status, 403);
  assert.equal((await http(`admin/accounts/${account.id}`, administrator, lock)).status, 200);
  const rows = await (await http("admin/accounts?q=restricted-trading", administrator)).json();
  assert.equal(rows[0].wallet_count, 2);
  assert.equal((await (await http("me", first)).json()).tradingRestricted, true);
  assert.equal((await (await http("me", account)).json()).tradingRestricted, true);
  assert.equal((await http("transactions", second, body())).status, 403);
  assert.equal((await http("transactions", account, { ...body(), walletAddress: first.address })).status, 403);
  const current = await prepare(first, id, { action: "dispute", reason: "Cần xác minh", request: "Xem hồ sơ" }, async () => chain);
  assert.equal(current.status, "Prepared");
  assert.equal((await http(`admin/accounts/${account.id}`, administrator, { ...lock, restricted: false })).status, 200);
  assert.equal((await http("transactions", second, body())).status, 201);
});

test("a mutual settlement needs independent confirmation and locks allocation to the case revision", async (t) => {
  const previous = process.env.VPAY_MUTUAL_SETTLEMENT;
  process.env.VPAY_MUTUAL_SETTLEMENT = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.VPAY_MUTUAL_SETTLEMENT;
    else process.env.VPAY_MUTUAL_SETTLEMENT = previous;
  });
  const { d, chain, provider } = await funded();
  chain.record = { ...escrow(d, 4, 2), resolver: resolver.address, deadline: 0 };
  await reconcile(d.id, chain);
  const path = `transactions/${d.id}/settlement-proposals`;
  const input = { revision: 2, buyerShare: "300", needsReturn: true, returnFeePayer: "seller", rationale: "Hoàn một phần sau khi nhận hàng." };
  assert.equal((await http(path, other, input)).status, 403);
  const proposal = await http(path, buyer, input);
  assert.equal(proposal.status, 201);
  const id = (await proposal.json()).id;
  assert.equal((await http(path, seller, input)).status, 409);
  assert.equal((await http(`${path}/${id}`, buyer, { action: "accept" })).status, 403);
  assert.equal((await http(`${path}/${id}`, seller, { action: "accept" })).status, 200);
  const command = { ...input, action: "decide", proposalId: id };
  await assert.rejects(prepare(resolver, d.id, { ...command, buyerShare: "301" }, provider), status(409));
  await assert.rejects(prepare(resolver, d.id, { ...command, returnFeePayer: "buyer" }, provider), status(409));
  assert.equal((await prepare(resolver, d.id, command, provider)).status, "Prepared");
  assert.equal((await deal(d.id)).phase, "Disputed");
  chain.record = { ...chain.record, revision: 3 };
  await reconcile(d.id, chain);
  await assert.rejects(prepare(resolver, d.id, { ...command, revision: 3 }, provider), status(409));
});

test("worker escalates a missed shipping deadline, schedules timeout release only for inspection", async () => {
  const { d, chain } = await funded();
  chain.record = { ...escrow(d, 1, 2), deadline: now() - 1 };
  await reconcile(d.id, chain);
  const tickThis = async () => {
    await run("UPDATE deals SET next_check=?", now() + 999);
    await run("UPDATE deals SET next_check=0 WHERE id=?", d.id);
    await tick(async () => chain);
  };
  await tickThis();
  assert(
    await one("SELECT * FROM alerts WHERE deal=? AND kind='ReviewOverdue'", d.id),
  );
  assert(
    !(await one(
      "SELECT * FROM intents WHERE deal=? AND action='release'",
      d.id,
    )),
  );
  chain.record = { ...escrow(d, 3, 3), deadline: now() - 1 };
  await tickThis();
  assert(
    await one(
      "SELECT * FROM intents WHERE deal=? AND action='release' AND status='Submitted'",
      d.id,
    ),
  );
  chain.record = { ...escrow(d, 4, 4), deadline: 0 };
  await tickThis();
  assert.equal(
    (
      await one(
        "SELECT count(*) AS n FROM intents WHERE deal=? AND action='release'",
        d.id,
      )
    ).n,
    1,
  );
});
test("two independent database connections contend for the same buyer reservation", async () => {
  const { t, p } = await setup(false),
    gate = new SharedArrayBuffer(4),
    workers = [];
  const work = (address) =>
    new Promise((resolve, reject) => {
      const script = `
      const {parentPort,workerData:w}=require("node:worker_threads");
      import(w.module).then(async ({accept})=>{
        parentPort.postMessage("ready");
        Atomics.wait(new Int32Array(w.gate),0,0);
        try {await accept({address:w.address},w.invite,w.preview);parentPort.postMessage(200);}
        catch(e){parentPort.postMessage(e.status || 500);}
      });
    `;
      const w = new Worker(script, {
        eval: true,
        workerData: {
          address,
          gate,
          invite: t.invitation,
          preview: p,
          module: new URL("../lib/deals.mjs", import.meta.url).href,
        },
      });
      workers.push(w);
      w.on("error", reject);
      w.on("message", (value) => {
        if (value === "ready") {
          if (++ready === 2) {
            Atomics.store(new Int32Array(gate), 0, 1);
            Atomics.notify(new Int32Array(gate), 0);
          }
        } else resolve(value);
      });
    });
  let ready = 0;
  try {
    assert.deepEqual(
      (await Promise.all([work(other.address), work(buyer.address)])).sort(),
      [200, 409],
    );
    assert.equal(
      (await one("SELECT count(*) AS n FROM acceptances WHERE deal=?", t.id)).n,
      1,
    );
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
});
test("verified return keeps refund conditional and makes the new decision reference the current revision", async () => {
  const { d, chain, provider } = await funded();
  chain.record = {
    ...escrow(d, 5, 4),
    resolver: resolver.address,
    buyer_share: 100n,
    deadline: now() + 100,
  };
  await reconcile(d.id, chain);
  await assert.rejects(
    () => label(seller, d.id, { leg: "return", tracking: "RET-100" }),
    status(403),
  );
  await label(buyer, d.id, { leg: "return", tracking: "RET-100" });
  await assert.rejects(
    prepare(seller, d.id, { action: "release", confirm: true }, provider),
    status(409),
  );
  chain.record = { ...chain.record, phase: 6, revision: 5 };
  await reconcile(d.id, chain);
  await assert.rejects(
    prepare(
      buyer,
      d.id,
      { action: "dispute", reason: "x", request: "y" },
      provider,
    ),
    status(403),
  );
  await prepare(
    seller,
    d.id,
    { action: "dispute", reason: "Serial khác", request: "Phân xử lại" },
    provider,
  );
  chain.record = { ...chain.record, phase: 7, revision: 6 };
  await reconcile(d.id, chain);
  await assert.rejects(
    prepare(
      resolver,
      d.id,
      {
        action: "decide",
        revision: 4,
        rationale: "old",
        buyerShare: "100",
        needsReturn: false,
      },
      provider,
    ),
    status(409),
  );
  assert.equal((await deal(d.id)).phase, "ReturnDisputed");
});
test("polling a transaction preserves the worker schedule and a conditional refund reduces seller expectations", async () => {
  const { d, chain } = await funded();
  const before = (await (await http("dashboard", seller)).json())
    .sellerExpectedStroops;
  await run("UPDATE deals SET next_check=0 WHERE id=?", d.id);
  chain.record = { ...escrow(d, 5, 2), buyer_share: 500n };
  await reconcile(d.id, chain);
  await reconcile(d.id, chain);
  assert.equal((await deal(d.id)).next_check, 0);
  const updated = await details(seller, d.id);
  assert.equal(updated.financial.lockedStroops, d.terms.amount);
  assert.equal(updated.financial.paidBuyerStroops, "0");
  assert.equal(
    BigInt(updated.financial.expectedSellerStroops),
    BigInt(d.terms.amount) - 500n,
  );
  const summary = await (await http("dashboard", seller)).json();
  assert.equal(BigInt(before) - BigInt(summary.sellerExpectedStroops), 500n);
});
test("an archived or indeterminate read cannot free a reserved payment", async () => {
  const { d } = await setup(),
    chain = chainDouble();
  const prepared = await prepare(
    buyer,
    d.id,
    { action: "fund", hash: d.hash, version: d.version },
    async () => chain,
  );
  chain.replies.set(prepared.hash, {
    status: "NOT_FOUND",
    latestLedger: 100,
    latestLedgerCloseTime: d.reserved_until + 1,
    oldestLedgerCloseTime: now() - 86400,
  });
  chain.absentAfter = async () => {
    throw Error("restore required");
  };
  await reconcile(d.id, chain);
  assert.equal((await deal(d.id)).phase, "Processing");
  assert.equal((await deal(d.id)).buyer, buyer.address);
});

test("disabled user is blocked across all user deal operations and dual-party email accounts can select party wallet", async () => {
  const s = await identity();
  const b = await identity();
  const created = await create(s, body());
  const p = await preview(created.invitation);
  await accept(b, created.invitation, p);
  const d0 = await deal(created.id);

  // Disable seller & buyer in DB and on local handles
  await run("UPDATE users SET disabled=1 WHERE address IN (?,?)", s.address, b.address);
  const disabledSeller = { ...s, disabled: 1 };
  const disabledBuyer = { ...b, disabled: 1 };

  // offeredTerms rejects disabled wallet with 403
  await assert.rejects(() => offeredTerms(disabledBuyer, created.invitation), status(403));

  // edit (terms, invite, cancel, leave) blocked for disabled users
  await assert.rejects(
    () => edit(disabledSeller, d0.id, "terms", { ...body(), version: 1 }),
    status(403),
  );
  await assert.rejects(() => edit(disabledSeller, d0.id, "invite", {}), status(403));
  await assert.rejects(() => edit(disabledSeller, d0.id, "cancel", {}), status(403));
  await assert.rejects(() => edit(disabledBuyer, d0.id, "leave", {}), status(403));
  assert.equal((await http(`transactions/${d0.id}/cancel`, s, {})).status, 403);

  // Re-enable temporarily to prepare fund intent, then disable before submit
  await run("UPDATE users SET disabled=0 WHERE address IN (?,?)", s.address, b.address);
  const chain = chainDouble();
  const provider = async () => chain;
  const fundIntent = await prepare(
    b,
    d0.id,
    { action: "fund", version: 1, hash: d0.hash },
    provider,
  );
  await run("UPDATE users SET disabled=1 WHERE address=?", b.address);
  await assert.rejects(
    () => submit(disabledBuyer, d0.id, { hash: fundIntent.hash, signedXdr: "signed-" + fundIntent.hash }, provider),
    status(403),
  );
  assert.equal(
    (await http(`transactions/${d0.id}/submit`, b, { hash: fundIntent.hash, signedXdr: "signed-" + fundIntent.hash })).status,
    403,
  );

  // Move deal to Funded
  chain.record = escrow(d0, 1, 1);
  chain.replies.set(fundIntent.hash, { status: "SUCCESS", ledger: 100 });
  await reconcile(d0.id, chain);

  // Disable both again and verify shipment, evidence, request_cancel, dispute
  await run("UPDATE users SET disabled=1 WHERE address IN (?,?)", s.address, b.address);
  await assert.rejects(
    () => label(disabledSeller, d0.id, { leg: "outbound", tracking: "DIS-12345" }),
    status(403),
  );
  assert.equal(
    (await http(`transactions/${d0.id}/shipment`, s, { leg: "outbound", tracking: "DIS-12345" })).status,
    403,
  );
  const pdf = Buffer.from("255044462d312e37", "hex").toString("base64");
  await assert.rejects(
    () => file(disabledSeller, d0.id, { base64: pdf, name: "a.pdf", type: "application/pdf" }),
    status(403),
  );
  assert.equal(
    (await http(`transactions/${d0.id}/evidence`, s, { base64: pdf, name: "a.pdf", type: "application/pdf" })).status,
    403,
  );
  await assert.rejects(
    () => prepare(disabledBuyer, d0.id, { action: "request_cancel" }, provider),
    status(403),
  );
  await assert.rejects(
    () => prepare(disabledBuyer, d0.id, { action: "dispute", reason: "r", request: "q" }, provider),
    status(403),
  );

  // Move to Inspecting and verify release blocked for disabled buyer
  chain.record = { ...escrow(d0, 3, 2), deadline: now() + 3600 };
  await reconcile(d0.id, chain);
  await assert.rejects(
    () => prepare(disabledBuyer, d0.id, { action: "release", confirm: true }, provider),
    status(403),
  );

  // Move to Disputed and verify note blocked for disabled buyer/seller
  chain.record = { ...escrow(d0, 4, 3), deadline: 0 };
  await reconcile(d0.id, chain);
  await assert.rejects(
    () => note(disabledBuyer, d0.id, { kind: "Response", content: "blocked" }),
    status(403),
  );
  assert.equal(
    (await http(`transactions/${d0.id}/notes`, b, { kind: "Response", content: "blocked" })).status,
    403,
  );

  // Dual-party email account: owns both seller and buyer wallets (e.g. legacy migrated data)
  await run("UPDATE users SET disabled=0 WHERE address IN (?,?)", s.address, b.address);
  const regRes = await http("auth/register", null, {
    email: `dual-${secret().slice(0, 8)}@example.test`,
    name: "Dual Owner",
    password: "a sufficiently long passphrase for dual test",
    acceptPolicy: true,
  });
  assert.equal(regRes.status, 201);
  const dualSession = { token: /^vpay_session=([a-f0-9]{64})/.exec(regRes.headers.get("set-cookie"))[1] };
  for (const w of [s, b]) {
    const ch = await (await http("auth/wallet/challenge", dualSession, { address: w.address })).json();
    const ver = await http("auth/wallet/verify", dualSession, {
      id: ch.id,
      signature: w.signChallenge(ch.message),
    });
    assert.equal(ver.status, 200);
  }
  // Passing buyer walletAddress selects buyer instead of forcing seller
  const noteAsBuyer = await http(`transactions/${d0.id}/notes`, dualSession, {
    kind: "Response",
    content: "buyer response",
    walletAddress: b.address,
  });
  assert.equal(noteAsBuyer.status, 201);
  const lastResp = await one(
    "SELECT actor FROM events WHERE deal=? AND kind='Response' ORDER BY id DESC LIMIT 1",
    d0.id,
  );
  assert.equal(lastResp.actor, b.address);
});

test("POST /admin/alerts validates integer revision and returns 400 on invalid input", async () => {
  const { d } = await funded();
  await run(
    "INSERT INTO alerts(deal,revision,kind,owner,due,state) VALUES(?,?,?,?,?,'Open')",
    d.id,
    1,
    "ReconciliationRequired",
    "admin",
    now() + 3600,
  );
  for (const badRevision of ["1", null, undefined, -1, 1.5, 2147483648, "not-a-number"]) {
    const res = await http("admin/alerts", administrator, {
      deal: d.id,
      revision: badRevision,
      kind: "ReconciliationRequired",
      reason: "escalating",
    });
    assert.equal(res.status, 400);
  }
  const okRes = await http("admin/alerts", administrator, {
    deal: d.id,
    revision: 1,
    kind: "ReconciliationRequired",
    reason: "escalating",
  });
  assert.equal(okRes.status, 200);
  assert.equal(
    (await one("SELECT state FROM alerts WHERE deal=? AND revision=1 AND kind='ReconciliationRequired'", d.id)).state,
    "Escalated",
  );
});

test("staff can close reviewed operational alerts while payout alerts require reconciliation", async (t) => {
  const previous = process.env.VPAY_ADMIN_ADDRESS;
  process.env.VPAY_ADMIN_ADDRESS = administrator.address;
  t.after(() => {
    if (previous === undefined) delete process.env.VPAY_ADMIN_ADDRESS;
    else process.env.VPAY_ADMIN_ADDRESS = previous;
  });
  const { d } = await setup();
  for (const kind of ["CarrierFailed", "PayoutReconciliationRequired"])
    await run("INSERT INTO alerts(deal,revision,kind,owner,due) VALUES(?,?,?,?,?)", d.id, 0, kind, "admin", now());
  const alert = { deal: d.id, revision: 0, kind: "CarrierFailed", reason: "Confirmed the delivery exception with the carrier" };
  assert.equal((await http("admin/alerts", administrator, { ...alert, action: "close" })).status, 409);
  assert.equal((await http("admin/alerts", administrator, alert)).status, 200);
  assert.equal((await http("admin/alerts", administrator, { ...alert, action: "close" })).status, 200);
  assert.equal((await http("admin/alerts", administrator, { ...alert, kind: "PayoutReconciliationRequired", action: "close" })).status, 409);
  assert.equal((await deal(d.id)).phase, "Reserved");
  assert.equal((await one("SELECT state FROM alerts WHERE deal=? AND kind='CarrierFailed'", d.id)).state, "Closed");
});

test("worker tick survives per-deal errors even when deal lookup fails and still runs subsequent tasks", async () => {
  const { d: healthy, chain: healthyChain } = await funded();
  const brokenId = secret();
  // Insert a corrupted deal with NO terms row so deal(brokenId) itself throws 404 inside catch()
  await run(
    `INSERT INTO deals(id,seller,buyer,invite,invite_until,version,phase,revision,deadline,next_check,contract,created)
     VALUES(?,?,?,?,?,1,'Funded',1,?,0,'broken-contract',?)`,
    brokenId,
    seller.address,
    buyer.address,
    null,
    now() + 600,
    now() + 600,
    now(),
  );
  // Set healthy deal to Inspecting with upcoming deadline so remindDeadlines() should emit a reminder
  const reminderDeadline = now() + 1800;
  healthyChain.record = { ...escrow(healthy, 3, 2), deadline: reminderDeadline };
  await reconcile(healthy.id, healthyChain);

  await run("UPDATE deals SET next_check=?", now() + 999);
  await run("UPDATE deals SET next_check=0 WHERE id IN (?,?)", brokenId, healthy.id);

  const processed = await tick(async (contractId) => {
    if (contractId === "broken-contract") throw new Error("simulated RPC outage");
    return healthyChain;
  });
  const byId = Object.fromEntries(processed.map((entry) => [entry.id, entry.state]));
  assert.equal(byId[brokenId], "RecoveryRequired");
  assert.equal(byId[healthy.id], "Inspecting");
  // Auxiliary task remindDeadlines() still ran despite broken deal crashing inside catch()
  const reminder = await one(
    "SELECT id FROM events WHERE deal=? AND kind='DeadlineReminder'",
    healthy.id,
  );
  assert(reminder);
});

test("stale or out-of-phase carrier_events are marked Superseded instead of staying Queued", async () => {
  const { d, chain } = await funded();
  const outbound = await label(seller, d.id, {
    leg: "outbound",
    tracking: "STALE-OUT-" + secret().slice(0, 8),
  });
  const ts = now();
  const queueEvent = async (id, leg, kind) => {
    await run(
      "INSERT INTO carrier_events(id,deal,leg,kind,at,body_hash,state,provider) VALUES(?,?,?,?,?,?,'Queued','simulated')",
      id,
      d.id,
      leg,
      kind,
      ts,
      digest(id),
    );
  };

  // Move deal past outbound phase into Inspecting (phase 3)
  chain.record = { ...escrow(d, 3, 3), deadline: ts + 3600 };
  await reconcile(d.id, chain);
  const inspecting = await deal(d.id);
  const eAcc = "stale-acc-" + secret().slice(0, 6);
  const eTr = "stale-tr-" + secret().slice(0, 6);
  const eDel = "stale-del-" + secret().slice(0, 6);
  await queueEvent(eAcc, "outbound", "Accepted");
  await queueEvent(eTr, "outbound", "InTransit");
  await queueEvent(eDel, "outbound", "Delivered");

  assert.equal(await nextCarrier(inspecting), undefined);
  for (const eid of [eAcc, eTr, eDel]) {
    assert.equal(
      (await one("SELECT state FROM carrier_events WHERE id=?", eid)).state,
      "Superseded",
    );
  }

  // Move deal to final phase (Released = 8) and ensure any remaining queued event is Superseded
  chain.record = { ...escrow(d, 8, 4), deadline: 0 };
  await reconcile(d.id, chain);
  const released = await deal(d.id);
  const eFinal = "stale-final-" + secret().slice(0, 6);
  await queueEvent(eFinal, "outbound", "InTransit");
  assert.equal(await nextCarrier(released), undefined);
  assert.equal(
    (await one("SELECT state FROM carrier_events WHERE id=?", eFinal)).state,
    "Superseded",
  );
  // Keep reference to outbound tracking used
  assert(outbound.tracking);
});

test("seller CancelResponse handover=false triggers NoHandover and executes on-chain cancel refund", async () => {
  const { d, chain } = await funded();
  const cancelAt = now() - 3;
  // Transition to CancelPending (phase 11)
  chain.record = { ...escrow(d, 11, 2), cancel_at: BigInt(cancelAt) };
  await reconcile(d.id, chain);
  assert.equal((await deal(d.id)).phase, "CancelPending");

  // Confirm seller hasn't handed over -> queues NoHandover and logs CancelResponse
  const noteRes = await note(seller, d.id, {
    kind: "CancelResponse",
    handover: false,
    content: "Chưa gửi hàng, đồng ý hoàn 100% tiền",
  });
  assert.equal(noteRes.ok, true);
  assert.equal(noteRes.refundQueued, true);
  const queued = await one(
    "SELECT * FROM carrier_events WHERE deal=? AND kind='NoHandover'",
    d.id,
  );
  assert(queued && queued.state === "Queued");

  // Mock send() settles escrow on-chain into Refunded (phase 9, 100% buyer_share)
  let preparedAction = null;
  let preparedAt = null;
  const origPrepare = chain.prepare.bind(chain);
  chain.prepare = async (dealObj, actor, action, data) => {
    preparedAction = action;
    preparedAt = data.at;
    return origPrepare(dealObj, actor, action, data);
  };
  chain.send = async (xdr) => {
    chain.sent.push(xdr);
    chain.record = {
      ...chain.record,
      phase: 9,
      revision: 3,
      deadline: 0,
      buyer_share: BigInt(d.terms.amount),
    };
    return { status: "PENDING" };
  };

  const refundRes = await executeCancelRefund(d.id, async () => chain);
  assert.equal(preparedAction, "cancel");
  assert.equal(preparedAt, cancelAt);
  assert.equal(refundRes.executed, true);
  assert.equal(refundRes.refunded, true);
  assert.equal(refundRes.phase, "Refunded");

  const finalDeal = await deal(d.id);
  assert.equal(finalDeal.phase, "Refunded");
  assert.equal(finalDeal.buyer_share, d.terms.amount);
  const verifiedEvent = await one(
    "SELECT state FROM carrier_events WHERE id=?",
    queued.id,
  );
  assert.equal(verifiedEvent.state, "Verified");

  // Guard: if carrier handover (Accepted) already exists, handover=false must be rejected (409)
  const { d: d2, chain: chain2 } = await funded();
  chain2.record = { ...escrow(d2, 11, 2), cancel_at: BigInt(now()) };
  await reconcile(d2.id, chain2);
  await run(
    "INSERT INTO carrier_events(id,deal,leg,kind,at,body_hash,state,provider) VALUES(?,?,?,?,?,?,?,?)",
    "handed-" + secret().slice(0, 6),
    d2.id,
    "outbound",
    "Accepted",
    now(),
    digest("acc"),
    "Queued",
    "simulated",
  );
  await assert.rejects(
    () =>
      note(seller, d2.id, {
        kind: "CancelResponse",
        handover: false,
        content: "Cannot claim no handover",
      }),
    status(409),
  );
});
