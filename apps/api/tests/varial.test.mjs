import test from "node:test";
import assert from "node:assert/strict";
import { stellarService } from "../../web/src/services/stellar.service.ts";
import { inviteToken, stroops, xlm } from "../../web/src/components/live/model.ts";
import { authDestination, authHref } from "../../web/src/lib/routes.ts";
import { fundingState } from "../../web/src/components/features/checkout/checkout-helpers.ts";

test("checkout requires reconciled funding before showing a receipt", () => {
  const reserved = { phase: "Reserved", revision: 0, reserved_until: 200, receipts: [] };
  assert.equal(fundingState(reserved, 100), "unfunded");
  assert.equal(fundingState(reserved, 201), "expired");
  assert.equal(fundingState({ ...reserved, phase: "Cancelled" }, 100), "cancelled");
  assert.equal(fundingState({ ...reserved, receipts: [{ action: "fund", status: "Failed" }] }, 100), "failed");
  assert.equal(fundingState({ ...reserved, phase: "Processing", receipts: [{ action: "fund", status: "Prepared" }] }, 100), "prepared");
  assert.equal(fundingState({ ...reserved, phase: "Processing", receipts: [{ action: "fund", status: "Submitted" }] }, 100), "pending");
  assert.equal(fundingState({ ...reserved, phase: "Funded" }, 100), "unfunded");
  assert.equal(fundingState({ ...reserved, phase: "Funded", revision: 1 }, 100), "confirmed");
  assert.equal(fundingState({ ...reserved, phase: "Refunded", revision: 4 }, 100), "confirmed");
});

test("login returns to an internal invitation and discards external destinations", () => {
  const invite = `/join/${"ab".repeat(32)}/agreement?view=full`;
  const login = new URL(authHref("/login", invite), "https://vpay.example");
  assert.equal(authDestination(login.searchParams.get("next")), invite);
  for (const url of ["https://elsewhere.test", "//elsewhere.test", "/\\elsewhere.test", "/\t/elsewhere.test", "/app/../login"]) {
    assert.equal(authDestination(url), "/app/dashboard");
  }
});

test("checkout preserves one stroop, supports decimal commas and rejects amounts beyond the Stellar limit", () => {
  assert.equal(stroops("0,0000001"), "1");
  assert.equal(stroops("922337203685.4775807"), "9223372036854775807");
  assert.equal(xlm("10000001"), "1,0000001");
  assert.throws(() => stroops("922337203685.4775808"));
  assert.throws(() => stroops("1.00000001"));
});
test("invitation input resolves the code and both generations of same-origin invitation links", (t) => {
  const prior = globalThis.window;
  globalThis.window = { location: { origin: "http://localhost:3000" } };
  t.after(() => { if (prior === undefined) delete globalThis.window; else globalThis.window = prior; });
  const code = "ab".repeat(32);
  for (const input of [code, "/join/" + code, "/testnet?invite=" + code]) assert.equal(inviteToken(input), code);
  assert.throws(() => inviteToken("https://example.org/join/" + code));
  assert.throws(() => inviteToken("invalid"));
});

test("Varial requests the Testnet account, verifies a signed challenge, then signs only the prepared transaction", async (t) => {
  const address = "GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L";
  let activeAddress = address;
  const networkPassphrase = "Test SDF Network ; September 2015";
  let network = "Public Global Stellar Network ; September 2015";
  let disconnected = 0;
  const wallet = {
    isConnected: async () => ({ isConnected: true }),
    requestAccess: async () => ({ address: activeAddress }),
    disconnect: async () => { disconnected += 1; return {}; },
    getNetworkDetails: async () => ({ networkPassphrase: network }),
    signMessage: async (message, options) => {
      assert.equal(message, "server challenge");
      assert.equal(options.address, address);
      return { signedMessage: "wallet-signature", signerAddress: address };
    },
    signTransaction: async (xdr, options) => {
      assert.equal(xdr, "prepared-xdr");
      assert.deepEqual(options, { address, networkPassphrase });
      return { signedTxXdr: "wallet-signed-xdr", signerAddress: address };
    },
  };
  const previous = globalThis.window;
  globalThis.window = { freighterApi: wallet };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const requests = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    const b = JSON.parse(init.body);
    requests.push(path);
    assert.equal(init.credentials, "same-origin");
    if (path.endsWith("/challenge")) {
      assert.deepEqual(b, { address });
      return Response.json({ id: "nonce", message: "server challenge" });
    }
    if (path.endsWith("/verify")) {
      assert.deepEqual(b, { id: "nonce", signature: "wallet-signature" });
      return Response.json({ address });
    }
    if (path.endsWith("/prepare"))
      return Response.json({
        hash: "tx-hash",
        xdr: "prepared-xdr",
        status: "Prepared",
      });
    assert(path.endsWith("/submit"));
    assert.deepEqual(b, { hash: "tx-hash", signedXdr: "wallet-signed-xdr", walletAddress: address });
    return Response.json({ hash: "tx-hash", status: "Submitted" });
  });
  await assert.rejects(stellarService.connectWallet(), /Testnet/);
  assert.equal(requests.length, 0);
  network = networkPassphrase;
  assert.equal((await stellarService.connectWallet()).address, address);
  activeAddress = "different-wallet";
  await assert.rejects(stellarService.connectWallet("FREIGHTER", true, { expectedAddress: address }), { errorCode: "WALLET_ACCOUNT_MISMATCH" });
  await assert.rejects(stellarService.invoke("id", address, { action: "release", confirm: true }), { errorCode: "WALLET_ACCOUNT_MISMATCH" });
  assert.equal(requests.length, 2);
  activeAddress = address;
  assert.equal((await stellarService.connectWallet("FREIGHTER", true, { verifiedWallets: [address] })).address, address);
  assert.equal(requests.length, 2);
  assert.equal(disconnected, 0);
  assert.equal((await stellarService.connectWallet("FREIGHTER", true, { verifiedWallets: [address], forcePrompt: true })).address, address);
  assert.equal(disconnected, 1);
  assert.equal(requests.length, 4);
  assert.equal(
    (
      await stellarService.invoke("id", address, {
        action: "release",
        confirm: true,
      })
    ).status,
    "Submitted",
  );
  assert.equal(requests.length, 6);
});
