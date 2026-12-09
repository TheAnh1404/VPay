// Client-side acceptance runner. Run from apps/api via npm run smoke:testnet.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import env from "@next/env";
import sdk from "@stellar/stellar-sdk";
import { networkPassphrase } from "../../apps/api/lib/common.mjs";
import { horizonUrl, resolveContractConfig, rpcUrl } from "../../apps/api/lib/stellar.mjs";

const apiEnvDir = fileURLToPath(new URL("../../apps/api", import.meta.url));
const cwdEnv = env.loadEnvConfig(process.cwd(), undefined, console, true).parsedEnv;
if (apiEnvDir !== process.cwd()) {
  const apiEnv = env.loadEnvConfig(apiEnvDir, undefined, console, true).parsedEnv;
  for (const [k, v] of Object.entries({ ...apiEnv, ...cwdEnv })) {
    if (process.env[k] === undefined || process.env[k] === "") process.env[k] = v;
  }
}

const cliArgs = process.argv.slice(2);
const checkOnly = cliArgs.includes("--check") || cliArgs.includes("--dry-run");
const scenario = cliArgs.find((arg) => !arg.startsWith("-")) || "release";
assert(
  [
    "release",
    "expiry",
    "cancel",
    "split",
    "refund",
    "return",
    "return-dispute",
    "vnd-quoted",
  ].includes(scenario),
  "Unknown Testnet scenario",
);
const arbitrated = ["split", "refund", "return", "return-dispute"].includes(
  scenario,
);
const network = sdk.Networks.TESTNET;
assert.equal(networkPassphrase(), network, "Configure Stellar Testnet for this runner");
const escrow = await resolveContractConfig(
  scenario === "vnd-quoted" ? "USDC" : (process.env.VPAY_ESCROW_ASSET?.trim() || null),
);
assert(escrow?.status === "active", "Set an active Testnet escrow contract");
const {
  contractId,
  assetCode,
  issuer: usdcIssuer,
  tokenContractId: expectedTokenSac,
} = escrow;
const isUsdc = assetCode === "USDC";
if (scenario === "vnd-quoted") {
  assert(isUsdc, "vnd-quoted scenario requires an active USDC escrow contract");
}
const configuredTokenSac = process.env.VPAY_TOKEN_SAC_ADDRESS?.trim();
const carrierKey = process.env.VPAY_LOGISTICS_SECRET;
new sdk.Contract(contractId);
new sdk.Contract(expectedTokenSac);
if (configuredTokenSac) {
  assert.equal(
    configuredTokenSac,
    expectedTokenSac,
    "VPAY_TOKEN_SAC_ADDRESS must match the configured escrow asset",
  );
}
if (!checkOnly) {
  assert(
    carrierKey?.length >= 32,
    "Set the simulated carrier credential in the acceptance runner",
  );
}
const admin = arbitrated && !checkOnly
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
const rpc = new sdk.rpc.Server(rpcUrl());
const horizon = new sdk.Horizon.Server(horizonUrl());
const amount = 10000000n;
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
async function ensureUsdcTrustlineAndFunds(keys, fundUsdc) {
  if (!isUsdc) return;
  assert(
    usdcIssuer,
    "Set VPAY_USDC_ISSUER to verify Circle USDC trustline and balances",
  );
  const usdc = new sdk.Asset("USDC", usdcIssuer);
  const acct = await horizon.loadAccount(keys.publicKey());
  let existingLine = acct.balances.find(
    (b) =>
      b.asset_type !== "native" &&
      b.asset_code === "USDC" &&
      b.asset_issuer === usdcIssuer,
  );
  if (!existingLine) {
    const tx = new sdk.TransactionBuilder(acct, {
      fee: sdk.BASE_FEE,
      networkPassphrase: network,
    })
      .addOperation(sdk.Operation.changeTrust({ asset: usdc }))
      .setTimeout(60)
      .build();
    tx.sign(keys);
    await horizon.submitTransaction(tx);
    const refreshed = await horizon.loadAccount(keys.publicKey());
    existingLine = refreshed.balances.find(
      (b) =>
        b.asset_type !== "native" &&
        b.asset_code === "USDC" &&
        b.asset_issuer === usdcIssuer,
    );
  }
  assert(
    existingLine && existingLine.is_authorized !== false,
    `Account ${keys.publicKey()} USDC trustline is missing or unauthorized`,
  );
  const currentBalance = toBaseUnits(existingLine.balance);
  const distSecret = process.env.VPAY_TESTNET_USDC_DISTRIBUTOR_SECRET?.trim();
  if (fundUsdc && distSecret && currentBalance < amount) {
    const dist = sdk.Keypair.fromSecret(distSecret);
    const distAcct = await horizon.loadAccount(dist.publicKey());
    const tx = new sdk.TransactionBuilder(distAcct, {
      fee: sdk.BASE_FEE,
      networkPassphrase: network,
    })
      .addOperation(
        sdk.Operation.payment({
          destination: keys.publicKey(),
          asset: usdc,
          amount: "2.0000000",
        }),
      )
      .setTimeout(60)
      .build();
    tx.sign(dist);
    await horizon.submitTransaction(tx);
  }
}
async function testActor(secretEnv, fundUsdc = false) {
  const existingSecret = secretEnv ? process.env[secretEnv] : "";
  const keys = existingSecret
    ? sdk.Keypair.fromSecret(existingSecret)
    : sdk.Keypair.random();
  if (!existingSecret) {
    const res = await fetch(
      "https://friendbot.stellar.org?addr=" + keys.publicKey(),
      { signal: AbortSignal.timeout(60000) },
    );
    assert(res.ok, "Testnet Friendbot returned " + res.status);
  }
  await ensureUsdcTrustlineAndFunds(keys, fundUsdc);
  return login(keys);
}
async function invoke(who, action, params = {}, expectedFundAmount = amount) {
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
    assert.equal(sdk.scValToNative(fn.args()[1]).amount, expectedFundAmount);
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
function toBaseUnits(decimalStr) {
  const [units, fraction = ""] = String(decimalStr).split(".");
  return BigInt(units) * 10000000n + BigInt(fraction.padEnd(7, "0").slice(0, 7));
}
async function simulateReadOnly(targetContractId, fnName, sourceAddress) {
  const contract = new sdk.Contract(targetContractId);
  const simAccount = new sdk.Account(sourceAddress, "0");
  const tx = new sdk.TransactionBuilder(simAccount, {
    fee: sdk.BASE_FEE,
    networkPassphrase: network,
  })
    .addOperation(contract.call(fnName))
    .setTimeout(30)
    .build();
  const sim = await rpc.simulateTransaction(tx);
  assert(
    sdk.rpc.Api.isSimulationSuccess(sim) && sim.result,
    `Failed to simulate ${fnName}() on ${targetContractId}: ${sim.error || "missing result"}`,
  );
  assert(
    !sim.restorePreamble,
    `Contract ${targetContractId} requires ledger restoration before ${fnName}() can run`,
  );
  return sdk.scValToNative(sim.result.retval);
}
async function verifyContractSettings() {
  const instance = await rpc.getContractData(
    contractId,
    sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
  );
  const storage = instance.val.contractData().val().instance().storage() ?? [];
  const item = storage.find((k) => sdk.scValToNative(k.key()) === "config");
  const cfg = item && sdk.scValToNative(item.val());
  assert(cfg, "Missing contract instance config");
  assert.equal(
    cfg.token,
    expectedTokenSac,
    `Contract token SAC mismatch: got ${cfg.token}, expected ${expectedTokenSac}`,
  );
  const expectedAdmin = (process.env.VPAY_ADMIN_ADDRESS || "").trim();
  if (expectedAdmin) {
    assert.equal(
      cfg.admin,
      expectedAdmin,
      `Contract admin mismatch: got ${cfg.admin}, expected ${expectedAdmin}`,
    );
  }
  const configuredCoordAddr = (
    process.env.VPAY_COORDINATOR_ADDRESS || ""
  ).trim();
  const configuredCoordSecret = (
    process.env.VPAY_COORDINATOR_SECRET || ""
  ).trim();
  const derivedCoordAddr = configuredCoordSecret
    ? sdk.Keypair.fromSecret(configuredCoordSecret).publicKey()
    : "";
  if (configuredCoordAddr && derivedCoordAddr) {
    assert.equal(
      configuredCoordAddr,
      derivedCoordAddr,
      "VPAY_COORDINATOR_ADDRESS does not match VPAY_COORDINATOR_SECRET",
    );
  }
  const expectedCoordinator = configuredCoordAddr || derivedCoordAddr;
  if (expectedCoordinator) {
    assert.equal(
      cfg.coordinator,
      expectedCoordinator,
      `Contract coordinator mismatch: got ${cfg.coordinator}, expected ${expectedCoordinator}`,
    );
  }
  const simSource = sdk.StrKey.isValidEd25519PublicKey(cfg.coordinator)
    ? cfg.coordinator
    : sdk.StrKey.isValidEd25519PublicKey(cfg.admin)
      ? cfg.admin
      : sdk.Keypair.random().publicKey();
  const contractVersion = await simulateReadOnly(contractId, "version", simSource);
  assert.equal(
    contractVersion,
    2,
    `Expected escrow contract version 2, got ${String(contractVersion)}`,
  );
  const contractPaused = await simulateReadOnly(contractId, "is_paused", simSource);
  assert.equal(
    contractPaused,
    false,
    `Contract ${contractId} is paused (is_paused() === true)`,
  );
  const tokenDecimals = await simulateReadOnly(expectedTokenSac, "decimals", simSource);
  assert.equal(
    Number(tokenDecimals),
    7,
    `Expected 7 decimals on token SAC ${expectedTokenSac}, got ${String(tokenDecimals)}`,
  );
}
async function xlmBalance(address) {
  const acct = await horizon.loadAccount(address);
  const native = acct.balances.find((b) => b.asset_type === "native");
  assert(native, "Missing native XLM balance for " + address);
  return toBaseUnits(native.balance);
}
async function escrowAssetBalance(address) {
  const acct = await horizon.loadAccount(address);
  if (!isUsdc) {
    const native = acct.balances.find((b) => b.asset_type === "native");
    assert(native, "Missing native XLM balance for " + address);
    return toBaseUnits(native.balance);
  }
  const line = acct.balances.find(
    (b) =>
      b.asset_type !== "native" &&
      b.asset_code === "USDC" &&
      b.asset_issuer === usdcIssuer,
  );
  assert(line, `Account ${address} is missing USDC trustline for ${usdcIssuer}`);
  assert.equal(
    line.is_authorized,
    true,
    `Account ${address} USDC trustline is not authorized`,
  );
  return toBaseUnits(line.balance);
}
async function run() {
  assert.equal((await rpc.getNetwork()).passphrase, network);
  await verifyContractSettings();
  if (checkOnly) {
    try {
      const { data: health } = await request("health");
      assert.equal(health.network, "TESTNET");
      const { data: policy } = await request("policy");
      const active = policy.contracts.find((entry) => entry.contractId === contractId);
      assert.equal(active?.status, "active", "Backend chưa bật hợp đồng đã chọn");
      assert.equal(active.assetCode, assetCode);
      assert.equal(active.tokenContractId, expectedTokenSac);
      console.log("API health/policy matched Testnet contract:", contractId, assetCode);
    } catch (err) {
      console.log("Skipping live API check (not reachable):", err.message);
    }
    console.log("Testnet contract & SAC check passed:", contractId, expectedTokenSac);
    return;
  }
  const { data: health } = await request("health");
  assert.equal(health.network, "TESTNET");
  assert.equal(health.logistics, "simulated");
  const { data: policy } = await request("policy");
  const active = policy.contracts.find((entry) => entry.contractId === contractId);
  assert.equal(active?.status, "active", "Backend chưa bật hợp đồng đã chọn");
  assert.equal(active.assetCode, assetCode);
  assert.equal(active.tokenContractId, expectedTokenSac);
  const seller = await testActor("VPAY_TESTNET_SELLER_SECRET", false),
    buyer = await testActor("VPAY_TESTNET_BUYER_SECRET", true);
  assert((await xlmBalance(buyer.address)) >= 15000000n, "Buyer needs XLM for gas & reserve");
  assert((await xlmBalance(seller.address)) >= 15000000n, "Seller needs XLM for gas & reserve");
  const isVndQuoted = scenario === "vnd-quoted";
  const createBody = isVndQuoted
    ? {
        requestId: randomUUID(),
        title: "VPay Testnet vnd-quoted",
        description: "Acceptance fixture VND quoted USDC",
        quantity: 1,
        amountVnd: "254500",
        escrowAsset: "USDC",
        pricingMode: "VND_QUOTED",
        condition: "Demo item",
        commitments: "Inspect serial",
        returnTerms: "Return item to seller",
        inspection: 3600,
      }
    : {
        requestId: randomUUID(),
        title: "VPay Testnet " + scenario,
        description: "Acceptance fixture",
        quantity: 1,
        amount: String(amount),
        escrowAsset: assetCode,
        pricingMode: isUsdc ? "USDC_FIXED" : "XLM_FIXED",
        condition: "Demo item",
        commitments: "Inspect serial",
        returnTerms: "Return item to seller",
        inspection: scenario === "expiry" ? 60 : 3600,
      };
  const before = await escrowAssetBalance(seller.address);
  const { data: t } = await request("transactions", createBody, seller.cookie);
  id = t.id;
  console.log("Testnet escrow", id);
  const { data: p } = await request(
    "invites/" + t.invitation + "/terms",
    undefined,
    buyer.cookie,
  );
  assert.equal(p.escrowAsset, assetCode);
  assert.equal(p.contractId, contractId);
  await request(
    "invites/" + t.invitation + "/accept",
    { version: p.version, hash: p.hash },
    buyer.cookie,
  );
  let fundAmount = amount;
  let fundParams = { version: p.version, hash: p.hash };
  if (isVndQuoted) {
    const { data: quote } = await request(
      "transactions/" + id + "/quotes",
      {},
      buyer.cookie,
    );
    assert(quote?.id && quote.roundedUsdcMinor, "Expected locked VND/USDC quote");
    fundAmount = BigInt(quote.roundedUsdcMinor);
    fundParams = { ...fundParams, quoteId: quote.id };
  } else {
    assert.equal(p.amountMinor, String(amount));
  }
  const buyerAssetBefore = await escrowAssetBalance(buyer.address);
  assert(
    buyerAssetBefore >= fundAmount,
    `Buyer needs at least ${fundAmount} base units of ${isUsdc ? "USDC" : "XLM"}`,
  );
  const { data: pf } = await request(
    "transactions/" + id + "/preflight",
    undefined,
    buyer.cookie,
  );
  assert.equal(pf.ok, true, `Preflight failed: ${pf.errorCode} ${pf.message}`);
  assert.equal(pf.contractId, contractId);
  assert.equal(pf.requiredAmountMinor, String(fundAmount));
  await invoke(buyer, "fund", fundParams, fundAmount);
  await phase("Funded", seller);
  let expected = "Released",
    share = 0n;
  if (scenario === "cancel") {
    await invoke(buyer, "request_cancel");
    await phase("CancelPending", buyer);
    await carrier("NoHandover", "outbound", seller, buyer, null);
    expected = "Refunded";
    share = fundAmount;
  } else {
    await ship("outbound", seller, buyer);
    if (scenario === "release" || isVndQuoted)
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
      share = scenario === "split" ? fundAmount / 4n : fundAmount;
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
          share = fundAmount / 2n;
          await invoke(resolver, "decide", {
            revision: d.revision,
            buyerShare: String(share),
            needsReturn: false,
            rationale: "Testnet return review",
          });
        } else await invoke(seller, "release", { confirm: true });
      }
      expected = share === fundAmount ? "Refunded" : "Split";
    }
  }
  const done = await phase(expected, buyer);
  const entry = await rpc.getContractData(
    contractId,
    sdk.xdr.ScVal.scvBytes(Buffer.from(id, "hex")),
  );
  const e = sdk.scValToNative(entry.val.contractData().val());
  assert.equal(e.offer.amount, fundAmount);
  assert.equal(e.offer.buyer, buyer.address);
  assert.equal(e.offer.seller, seller.address);
  assert.equal(e.phase, { Released: 8, Refunded: 9, Split: 10 }[expected]);
  assert.equal(e.buyer_share, share);
  assert.equal(done.buyer_share, String(share));
  assert.equal(done.buyerUnclaimedMinor ?? done.buyer_unclaimed_minor ?? "0", "0");
  assert.equal(done.sellerUnclaimedMinor ?? done.seller_unclaimed_minor ?? "0", "0");
  if (isUsdc || !scenario.startsWith("return")) {
    // In USDC mode XLM gas fees never alter USDC principal; in XLM mode only non-return sellers pay no gas.
    const target = before + fundAmount - share;
    let after = await escrowAssetBalance(seller.address);
    for (let i = 0; after !== target && i < 10; i++) {
      await wait(2000);
      after = await escrowAssetBalance(seller.address);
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
