import test, { suite } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign } from "node:crypto";
import { digest, now, secret } from "../lib/common.mjs";
import { challenge, login } from "../lib/accounts.mjs";
import { closeDb, log, one, run } from "../lib/db.mjs";
import { accept, create, preview } from "../lib/deals.mjs";
import { deliverTransactionMail } from "../lib/mail.mjs";
import { handle } from "../lib/http.mjs";

let testDir;
let sellerWallet;
let buyerWallet;
let outsiderWallet;
let adminWallet;

async function identity() {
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
  const c = await challenge(address);
  const signature = signChallenge(c.message);
  const session = await login({ id: c.id, signature });
  return {
    address,
    token: session.token,
    authenticated: now(),
    signChallenge,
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

async function linkedAccount(email, wallets, verified = true) {
  const reg = await http("auth/register", null, {
    email,
    name: email.split("@")[0],
    password: "vpay notifications passphrase",
    acceptPolicy: true,
  });
  assert.equal(reg.status, 201);
  const token = /^vpay_session=([a-f0-9]{64})/.exec(reg.headers.get("set-cookie"))[1];
  const session = { token, authenticated: now() };
  const row = await one("SELECT id FROM accounts WHERE email=?", email);
  if (verified) {
    await run("UPDATE accounts SET email_verified_at=? WHERE id=?", now(), row.id);
  }
  for (const w of wallets) {
    const ch = await (await http("auth/wallet/challenge", session, { address: w.address })).json();
    const res = await http("auth/wallet/verify", session, {
      id: ch.id,
      signature: w.signChallenge(ch.message),
    });
    assert.equal(res.status, 200);
  }
  return { ...session, id: row.id, email };
}

const dealBody = () => ({
  requestId: secret(),
  title: "Laptop Dell XPS 15",
  description: "Máy đẹp 99%",
  condition: "Đã qua sử dụng",
  commitments: "Đúng mô tả",
  returnTerms: "Hoàn đủ phụ kiện",
  amount: "50000000",
  quantity: 1,
});

suite("Notifications & Delivery", () => {
  let prevDb;
  let prevAdmin;

  test.before(async () => {
    prevDb = process.env.VPAY_DB;
    prevAdmin = process.env.VPAY_ADMIN_ADDRESS;
    await closeDb();
    delete process.env.DATABASE_URL;
    testDir = mkdtempSync(join(tmpdir(), "vpay-notif-test-"));
    process.env.VPAY_DB = join(testDir, "notif.sqlite");
    sellerWallet = await identity();
    buyerWallet = await identity();
    outsiderWallet = await identity();
    adminWallet = await identity();
    process.env.VPAY_ADMIN_ADDRESS = adminWallet.address;
  });

  test.after(async () => {
    await closeDb();
    if (prevDb === undefined) delete process.env.VPAY_DB;
    else process.env.VPAY_DB = prevDb;
    if (prevAdmin === undefined) delete process.env.VPAY_ADMIN_ADDRESS;
    else process.env.VPAY_ADMIN_ADDRESS = prevAdmin;
    rmSync(testDir, { recursive: true, force: true });
  });

  test("creates per-recipient inbox notifications, tracks unread count, supports mark-read & archive, and enforces isolation", async () => {
    const secondSellerWallet = await identity();
    const sellerAcct = await linkedAccount("seller-inbox@example.test", [sellerWallet, secondSellerWallet]);
    const { id, invitation } = await create(sellerWallet, dealBody());
    await accept(buyerWallet, invitation, await preview(invitation));

    // Accepted triggers 1 in-app notification for seller account (not duplicated per wallet)
    let sellerInbox = await (await http("notifications/inbox", sellerAcct)).json();
    assert.equal(sellerInbox.items.length, 1);
    assert.equal(sellerInbox.unreadCount, 1);
    assert.equal(sellerInbox.items[0].category, "ESCROW");
    assert.equal(sellerInbox.items[0].read, false);
    assert.match(sellerInbox.items[0].message, /Laptop Dell XPS 15/);

    // EscrowConfirmed Funded notifies both buyer and seller
    await log(id, "stellar", "EscrowConfirmed", {
      phase: "Funded",
      previousPhase: "Processing",
    });
    // Duplicate same-phase EscrowConfirmed does not duplicate notification
    await log(id, "stellar", "EscrowConfirmed", {
      phase: "Funded",
      previousPhase: "Funded",
    });
    // DeadlineReminder notifies buyer with HIGH/URGENT priority
    await log(id, buyerWallet.address, "DeadlineReminder", {
      phase: "Inspecting",
      deadline: now() + 3600,
    }, "recipient");

    const buyerSummary = await (await http("notifications/unread-count", buyerWallet)).json();
    assert.equal(buyerSummary.unreadCount, 2);
    assert.equal(buyerSummary.urgentCount, 1);

    // Filtering by category & unread
    const buyerEscrow = await (await http("notifications/inbox?category=ESCROW&unread=1", buyerWallet)).json();
    assert.equal(buyerEscrow.items.length, 2);

    // Outsider cannot read or mark buyer's notification
    const targetId = buyerEscrow.items[0].id;
    await http(`notifications/${targetId}/read`, outsiderWallet, {});
    assert.equal((await (await http("notifications/unread-count", buyerWallet)).json()).unreadCount, 2);

    // Mark one read
    const afterOneRead = await (await http(`notifications/${targetId}/read`, buyerWallet, {})).json();
    assert.equal(afterOneRead.unreadCount, 1);

    // Mark all read
    const afterAllRead = await (await http("notifications/read-all", buyerWallet, {})).json();
    assert.equal(afterAllRead.unreadCount, 0);

    // Archive removes from active inbox
    await http(`notifications/${targetId}/archive`, buyerWallet, {});
    const afterArchive = await (await http("notifications/inbox", buyerWallet)).json();
    assert.equal(afterArchive.items.length, 1);

    // Re-check seller didn't get DeadlineReminder for buyer
    sellerInbox = await (await http("notifications/inbox", sellerAcct)).json();
    assert.equal(sellerInbox.items.length, 2);
  });

  test("granular preferences allow toast toggle without verified email, support test-email with HTML and rate limit", async (t) => {
    const config = {
      VPAY_MAIL_RELAY_URL: "https://mail-relay.example.test",
      VPAY_MAIL_RELAY_TOKEN: secret(),
      VPAY_EMAIL_TOKEN_SECRET: secret(),
    };
    const prev = Object.fromEntries(Object.keys(config).map((k) => [k, process.env[k]]));
    t.after(() => {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });
    Object.assign(process.env, config);

    const w1 = await identity();
    const unverifiedAcct = await linkedAccount("unverified-toast@example.test", [w1], false);

    // Toggling inAppToast off works even when email is not verified
    const toastRes = await http("notification-preferences", unverifiedAcct, {
      channels: { email: false, inAppToast: false, browserPush: false },
      categories: { escrow: true, shipping: true, dispute: true, deadlines: true, security: true },
    });
    assert.equal(toastRes.status, 200);
    const toastJson = await toastRes.json();
    assert.equal(toastJson.channels.inAppToast, false);
    assert.equal(toastJson.channels.email, false);

    // Enabling email channel on unverified account fails 409
    const failRes = await http("notification-preferences", unverifiedAcct, {
      channels: { email: true, inAppToast: true, browserPush: false },
      categories: { escrow: true, shipping: true, dispute: true, deadlines: true, security: true },
    });
    assert.equal(failRes.status, 409);

    // Verified account can enable email, send test-email with HTML, and hits 429 on 4th try
    const w2 = await identity();
    const verifiedAcct = await linkedAccount("verified-html@example.test", [w2], true);
    const sent = [];
    t.mock.method(globalThis, "fetch", async (_url, options) => {
      sent.push(JSON.parse(options.body));
      return new Response(null, { status: 202 });
    });

    for (let i = 0; i < 3; i++) {
      const r = await http("notifications/test-email", verifiedAcct, {});
      assert.equal(r.status, 200);
    }
    assert.equal((await http("notifications/test-email", verifiedAcct, {})).status, 429);
    assert.equal(sent.length, 3);
    assert.match(sent[0].html, /<!doctype html>/i);
    assert.match(sent[0].html, /VPay/);

    // Verify deliverTransactionMail sends HTML too
    await http("notification-preferences", verifiedAcct, { updates: true, deadlines: true });
    const { id, invitation } = await create(w2, dealBody());
    await accept(buyerWallet, invitation, await preview(invitation));
    await log(id, "stellar", "EscrowConfirmed", { phase: "Funded", previousPhase: "Processing" });
    await deliverTransactionMail("https://vpay.example.test");
    assert.equal(sent.length, 4);
    assert.match(sent[3].html, /Laptop Dell XPS 15/);
  });

  test("admin can send targeted/broadcast notifications and inspect mail deliveries, while non-admin gets 403", async () => {
    const w = await identity();
    const acct = await linkedAccount("broadcast-target@example.test", [w], true);

    const forbidden = await http("admin/notifications/send", outsiderWallet, {
      scope: "target",
      target: acct.email,
      category: "SYSTEM",
      priority: "HIGH",
      title: "Không hợp lệ",
      message: "Test",
    });
    assert.equal(forbidden.status, 403);

    const res = await http("admin/notifications/send", adminWallet, {
      scope: "target",
      target: acct.email,
      category: "SYSTEM",
      priority: "URGENT",
      title: "Bảo trì hệ thống",
      message: "Hệ thống sẽ bảo trì lúc 23:00.",
      href: "/app/notifications",
      sendEmail: true,
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.sentCount, 1);
    assert.equal(body.queuedEmails, 1);

    const inbox = await (await http("notifications/inbox", acct)).json();
    assert.ok(inbox.items.some((i) => i.kind === "AdminNotice" && i.priority === "URGENT"));

    const deliveries = await (await http("admin/notifications/deliveries", adminWallet)).json();
    assert.ok(deliveries.transactionMail.some((m) => m.kind === "AdminNotice" && m.email === acct.email));
  });

  test("SSE stream emits real-time notification events", async () => {
    const controller = new AbortController();
    const res = await handle(
      new Request("http://localhost:4000/api/v1/notifications/stream", {
        method: "GET",
        signal: controller.signal,
        headers: {
          origin: "http://localhost:3000",
          cookie: "vpay_session=" + buyerWallet.token,
        },
      }),
      ["notifications", "stream"],
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/event-stream/);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    assert.match(decoder.decode(first.value), /event: ready/);

    await http("admin/notifications/send", adminWallet, {
      scope: "target",
      target: buyerWallet.address,
      category: "SYSTEM",
      priority: "HIGH",
      title: "Thông báo real-time",
      message: "Kiểm tra SSE stream",
    });

    const second = await reader.read();
    const chunk = decoder.decode(second.value);
    assert.match(chunk, /event: notification/);
    assert.match(chunk, /Thông báo real-time/);

    controller.abort();
    await reader.cancel().catch(() => {});
  });

  test("targeted buyer email invite sends in-app notification immediately for existing accounts and upon registration for new accounts", async () => {
    const existingEmail = "invited-existing@example.test";
    const existingBuyer = await linkedAccount(existingEmail, [], true);

    const { id } = await create(sellerWallet, dealBody());
    const inviteRes = await http(`transactions/${id}/invite`, sellerWallet, {
      targetEmail: existingEmail.toUpperCase(),
    });
    assert.equal(inviteRes.status, 200);
    const { invitation: token1 } = await inviteRes.json();

    const inbox1 = await (await http("notifications/inbox", existingBuyer)).json();
    const invNotif1 = inbox1.items.find((i) => i.kind === "DealInvitation" && i.deal === id);
    assert.ok(invNotif1);
    assert.equal(invNotif1.href, `/join/${token1}`);
    assert.equal(invNotif1.priority, "HIGH");
    assert.match(invNotif1.message, /Laptop Dell XPS 15/);

    // Invite a not-yet-registered email, then register -> notification appears automatically
    const futureEmail = "invited-future@example.test";
    const inviteRes2 = await http(`transactions/${id}/invite`, sellerWallet, {
      targetEmail: futureEmail,
    });
    assert.equal(inviteRes2.status, 200);
    const { invitation: token2 } = await inviteRes2.json();

    const regRes = await http("auth/register", null, {
      email: futureEmail,
      name: "Future Buyer",
      password: "future buyer passphrase",
      acceptPolicy: true,
    });
    assert.equal(regRes.status, 201);
    const futureToken = /^vpay_session=([a-f0-9]{64})/.exec(regRes.headers.get("set-cookie"))[1];
    const futureSession = { token: futureToken };

    const inbox2 = await (await http("notifications/inbox", futureSession)).json();
    const invNotif2 = inbox2.items.find((i) => i.kind === "DealInvitation" && i.deal === id);
    assert.ok(invNotif2);
    assert.equal(invNotif2.href, `/join/${token2}`);
  });
});
