// Client-side acceptance runner. Run from apps/api via npm run smoke:testnet.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import env from "@next/env";
import sdk from "@stellar/stellar-sdk";

env.loadEnvConfig(process.cwd());
const scenario = process.argv[2] || "release";
assert(
  [
    "release",
    "expiry",
    "cancel",
    "split",
    "refund",
    "return",
    "return-dispute",
  ].includes(scenario),
  "Unknown Testnet scenario",
);
const arbitrated = ["split", "refund", "return", "return-dispute"].includes(
  scenario,
);
const contractId = process.env.SOROBAN_ESCROW_CONTRACT_ID,
  carrierKey = process.env.VPAY_LOGISTICS_SECRET;
assert(contractId, "Set the deployed Testnet contract ID");
new sdk.Contract(contractId);
assert(
  carrierKey?.length >= 32,
  "Set the simulated carrier credential in the acceptance runner",
);
const admin = arbitrated
  ? sdk.Keypair.fromSecret(process.env.VPAY_SMOKE_ADMIN_SECRET)
  : null;
if (admin)
  assert.equal(
    admin.publicKey(),
    process.env.VPAY_ADMIN_ADDRESS,
    "Use the escrow's Testnet admin identity",
  );
const url =
  (process.env.VPAY_LOCAL_API || "http://localhost:4000") + "/api/v1/";
const rpc = new sdk.rpc.Server("https://soroban-testnet.stellar.org");
const horizon = new sdk.Horizon.Server("https://horizon-testnet.stellar.org");
const amount = 10000000n,
  network = sdk.Networks.TESTNET;
let id;
async function request(path, body, cookie, headers = {}) {
  const res = await fetch(url + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(path + " HTTP " + res.status + " " + String(data.error));
  return { data, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
async function login(key) {
  const address = key.publicKey();
  const { data: ch } = await request("auth/challenge", { address });
  const signature = key
    .sign(sdk.hash(Buffer.from("Stellar Signed Message:\n" + ch.message)))
    .toString("base64");
  const { cookie } = await request("auth/verify", { id: ch.id, signature });
  assert(cookie);
  return { address, key, cookie };
}
async function testActor() {
  const keys = sdk.Keypair.random();
  const res = await fetch(
    "https://friendbot.stellar.org?addr=" + keys.publicKey(),
    { signal: AbortSignal.timeout(60000) },
  );
  assert(res.ok, "Testnet Friendbot returned " + res.status);
  return login(keys);
}
async function invoke(who, action, params = {}) {
  const { data: intent } = await request(
    "transactions/" + id + "/prepare",
    { action, ...params },
    who.cookie,
  );
  assert(intent.xdr, "Expected a fresh unsigned transaction");
  const tx = sdk.TransactionBuilder.fromXDR(intent.xdr, network);
  assert.equal(tx.source, who.address);
  assert.equal(tx.hash().toString("hex"), intent.hash);
  assert.equal(tx.operations.length, 1);
  assert(BigInt(tx.fee) <= 1000000n);
  const op = tx.operations[0];
  assert.equal(op.type, "invokeHostFunction");
  assert.equal(op.func.switch().name, "hostFunctionTypeInvokeContract");
  const fn = op.func.value();
  assert.equal(
    sdk.Address.fromScAddress(fn.contractAddress()).toString(),
    contractId,
  );
  assert.equal(fn.functionName().toString(), action);
  assert.equal(
    Buffer.from(sdk.scValToNative(fn.args()[0])).toString("hex"),
    id,
  );
  if (action === "fund")
    assert.equal(sdk.scValToNative(fn.args()[1]).amount, amount);
  tx.sign(who.key);
  await request(
    "transactions/" + id + "/submit",
    { hash: intent.hash, signedXdr: tx.toXDR() },
    who.cookie,
  );
  console.log(action, intent.hash);
}
async function phase(name, actor) {
  const until = Date.now() + 300000;
  while (Date.now() < until) {
    const { data: d } = await request(
      "transactions/" + id + "/reconcile",
      {},
      actor.cookie,
    );
    if (d.phase === name) {
      console.log(name, "revision", d.revision);
      return d;
    }
    const failed = d.receipts.find((r) => r.status === "Failed");
    if (failed)
      throw new Error("Stellar rejected " + failed.action + " " + failed.hash);
    await wait(3500);
  }
  throw new Error(
    "Timed out awaiting " + name + " for " + id + "; check worker and receipts",
  );
}
async function carrier(kind, leg, sender, recipient, label) {
  const at = Math.floor(Date.now() / 1000);
  const event = {
    eventId: randomUUID(),
    deal: id,
    leg,
    tracking: label?.tracking ?? null,
    binding: label?.binding ?? null,
    sender: sender.address,
    recipient: recipient.address,
    kind,
    at,
  };
  const signature = createHmac("sha256", carrierKey)
    .update(String(at) + "." + JSON.stringify(Object.values(event)))
    .digest("hex");
  await request("logistics/webhook", event, null, {
    "x-vpay-signature": signature,
    "x-vpay-time": String(at),
  });
}
async function ship(leg, sender, recipient) {
  const { data: label } = await request(
    "transactions/" + id + "/shipment",
    { leg, tracking: "SIM-" + randomUUID().toUpperCase() },
    sender.cookie,
  );
  await carrier("Accepted", leg, sender, recipient, label);
  if (leg === "outbound") await phase("Shipped", sender);
  await carrier("Delivered", leg, sender, recipient, label);
  return phase(leg === "outbound" ? "Inspecting" : "ReturnInspect", recipient);
}
async function balance(address) {
  const acct = await horizon.loadAccount(address);
  const xlm = acct.balances.find((b) => b.asset_type === "native").balance;
  const [units, fraction = ""] = xlm.split(".");
  return BigInt(units) * 10000000n + BigInt(fraction.padEnd(7, "0"));
}
async function run() {
  const { data: health } = await request("health");
  assert.equal(health.network, "TESTNET");
  assert.equal(health.logistics, "simulated");
  assert.equal((await rpc.getNetwork()).passphrase, network);
  const seller = await testActor(),
    buyer = await testActor();
  const before = await balance(seller.address);
  const { data: t } = await request(
    "transactions",
    {
      requestId: randomUUID(),
      title: "VPay Testnet " + scenario,
      description: "Acceptance fixture",
      quantity: 1,
      amount: String(amount),
      condition: "Demo item",
      commitments: "Inspect serial",
      returnTerms: "Return item to seller",
      inspection: scenario === "expiry" ? 60 : 3600,
    },
    seller.cookie,
  );
  id = t.id;
  console.log("Testnet escrow", id);
  const { data: p } = await request(
    "invites/" + t.invitation + "/terms",
    undefined,
    buyer.cookie,
  );
  await request(
    "invites/" + t.invitation + "/accept",
    { version: p.version, hash: p.hash },
    buyer.cookie,
  );
  await invoke(buyer, "fund", { version: p.version, hash: p.hash });
  await phase("Funded", seller);
  let expected = "Released",
    share = 0n;
  if (scenario === "cancel") {
    await invoke(buyer, "request_cancel");
    await phase("CancelPending", buyer);
    await carrier("NoHandover", "outbound", seller, buyer, null);
    expected = "Refunded";
    share = amount;
  } else {
    await ship("outbound", seller, buyer);
    if (scenario === "release")
      await invoke(buyer, "release", { confirm: true });
    if (arbitrated) {
      await invoke(buyer, "dispute", {
        reason: "Testnet serial mismatch",
        request: "Inspect and allocate escrow",
      });
      await phase("Disputed", buyer);
      const operator = await login(admin),
        resolver = await testActor();
      await request(
        "admin/users",
        {
          address: resolver.address,
          permission: "resolver",
          enabled: true,
          reason: "Testnet acceptance",
        },
        operator.cookie,
      );
      await invoke(operator, "assign", { resolver: resolver.address });
      let d;
      const until = Date.now() + 120000;
      do {
        d = (
          await request(
            "transactions/" + id + "/reconcile",
            {},
            operator.cookie,
          )
        ).data;
        if (d.assigned === resolver.address) break;
        await wait(2500);
      } while (Date.now() < until);
      assert.equal(d.assigned, resolver.address);
      const needsReturn = scenario.startsWith("return");
      share = scenario === "split" ? amount / 4n : amount;
      await invoke(resolver, "decide", {
        revision: d.revision,
        buyerShare: String(share),
        needsReturn,
        rationale: "Testnet acceptance decision",
      });
      if (needsReturn) {
        await phase("ReturnRequired", buyer);
        await ship("return", buyer, seller);
        if (scenario === "return-dispute") {
          await invoke(seller, "dispute", {
            reason: "Return serial mismatch",
            request: "Reconsider refund",
          });
          d = await phase("ReturnDisputed", resolver);
          share = amount / 2n;
          await invoke(resolver, "decide", {
            revision: d.revision,
            buyerShare: String(share),
            needsReturn: false,
            rationale: "Testnet return review",
          });
        } else await invoke(seller, "release", { confirm: true });
      }
      expected = share === amount ? "Refunded" : "Split";
    }
  }
  const done = await phase(expected, buyer);
  const entry = await rpc.getContractData(
    contractId,
    sdk.xdr.ScVal.scvBytes(Buffer.from(id, "hex")),
  );
  const e = sdk.scValToNative(entry.val.contractData().val());
  assert.equal(e.offer.amount, amount);
  assert.equal(e.offer.buyer, buyer.address);
  assert.equal(e.offer.seller, seller.address);
  assert.equal(e.phase, { Released: 8, Refunded: 9, Split: 10 }[expected]);
  assert.equal(e.buyer_share, share);
  assert.equal(done.buyer_share, String(share));
  if (!scenario.startsWith("return")) {
    // In these scenarios Seller submitted no fee-bearing transaction.
    const target = before + amount - share;
    let after = await balance(seller.address);
    for (let i = 0; after !== target && i < 10; i++) {
      await wait(2000);
      after = await balance(seller.address);
    }
    assert.equal(after, target);
  }
  console.log(
    "Verified",
    scenario,
    "on Stellar Testnet",
    JSON.stringify(
      done.receipts.map(({ action, hash, status }) => ({
        action,
        hash,
        status,
      })),
    ),
  );
}
await run();
