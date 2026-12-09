import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import env from "@next/env";
import sdk from "@stellar/stellar-sdk";
import { DEFAULT_CIRCLE_TESTNET_USDC_ISSUER, networkPassphrase } from "../../apps/api/lib/common.mjs";
import { horizonUrl, rpcUrl, usdcIssuer } from "../../apps/api/lib/stellar.mjs";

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
const wasmPathArg = cliArgs.find((arg) => !arg.startsWith("-"));

const network = sdk.Networks.TESTNET;
assert.equal(networkPassphrase(), network, "Cần cấu hình Stellar Testnet để triển khai");
assert.equal(usdcIssuer(), DEFAULT_CIRCLE_TESTNET_USDC_ISSUER, "Cần dùng issuer Circle USDC Testnet");
assert.equal(new URL(rpcUrl()).protocol, "https:", "Cần endpoint Stellar RPC HTTPS");
assert.equal(new URL(horizonUrl()).protocol, "https:", "Cần endpoint Stellar Horizon HTTPS");

async function rpc(method, params = {}) {
  const response = await fetch(rpcUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15000),
  });
  assert(response.ok, `Stellar RPC ${method} trả HTTP ${response.status}`);
  const payload = await response.json();
  assert(!payload.error && payload.result, `Stellar RPC ${method} thất bại (${payload.error?.code ?? "thiếu kết quả"})`);
  return payload.result;
}

async function instance(contractId) {
  const key = sdk.xdr.LedgerKey.contractData(new sdk.xdr.LedgerKeyContractData({
    contract: new sdk.Address(contractId).toScAddress(),
    key: sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: sdk.xdr.ContractDataDurability.persistent(),
  }));
  const { entries } = await rpc("getLedgerEntries", { keys: [key.toXDR("base64")] });
  const entry = entries?.[0];
  return entry
    ? sdk.xdr.LedgerEntryData.fromXDR(entry.xdr, "base64").contractData().val().instance()
    : null;
}

async function simulateCall(contractId, fnName, sourceAddress) {
  const rpcServer = new sdk.rpc.Server(rpcUrl(), { timeout: 15000 });
  const contract = new sdk.Contract(contractId);
  const simAccount = new sdk.Account(sourceAddress, "0");
  const tx = new sdk.TransactionBuilder(simAccount, {
    fee: sdk.BASE_FEE,
    networkPassphrase: network,
  })
    .addOperation(contract.call(fnName))
    .setTimeout(30)
    .build();
  const sim = await rpcServer.simulateTransaction(tx);
  assert(
    sdk.rpc.Api.isSimulationSuccess(sim) && sim.result,
    `Mô phỏng ${fnName}() trên ${contractId} thất bại${sim.error ? `: ${sim.error}` : ""}`,
  );
  assert(
    !sim.restorePreamble,
    `Contract ${contractId} cần khôi phục ledger (restore) trước khi gọi ${fnName}()`,
  );
  return sdk.scValToNative(sim.result.retval);
}

function toStroops(decimalStr) {
  const [units, frac = ""] = String(decimalStr).split(".");
  return BigInt(units) * 10_000_000n + BigInt(frac.padEnd(7, "0").slice(0, 7));
}

async function checkDeployerXlm(address) {
  const accountResponse = await fetch(`${horizonUrl()}/accounts/${address}`, {
    signal: AbortSignal.timeout(15000),
  });
  assert(accountResponse.ok, `Không đọc được ví deployer Testnet (HTTP ${accountResponse.status})`);
  const acct = await accountResponse.json();
  const native = acct.balances?.find((b) => b.asset_type === "native");
  assert(native && toStroops(native.balance) >= 50_000_000n, "Ví deployer Testnet cần tối thiểu 5 XLM để upload WASM và triển khai");
  return acct.sequence;
}

assert.equal((await rpc("getNetwork")).passphrase, network, "RPC đang kết nối sai mạng");
const tokenId = new sdk.Asset("USDC", usdcIssuer()).contractId(network);
assert(await instance(tokenId), "Không tìm thấy Circle USDC SAC trên Stellar Testnet");
const tokenDecimals = await simulateCall(tokenId, "decimals", sdk.Keypair.random().publicKey());
assert.equal(Number(tokenDecimals), 7, `Circle USDC SAC phải có 7 chữ số thập phân, nhận được ${String(tokenDecimals)}`);

const deployerSecret = process.env.VPAY_TESTNET_DEPLOYER_SECRET?.trim() || "";
const coordinatorSecret = process.env.VPAY_COORDINATOR_SECRET?.trim() || "";
const coordinatorAddress = process.env.VPAY_COORDINATOR_ADDRESS?.trim() || "";
const admin = process.env.VPAY_ADMIN_ADDRESS?.trim() || "";

assert(admin && sdk.StrKey.isValidEd25519PublicKey(admin), "Thiếu VPAY_ADMIN_ADDRESS hợp lệ");
assert.notEqual(admin, usdcIssuer(), "VPAY_ADMIN_ADDRESS không được trùng issuer USDC");

let coordinator = coordinatorAddress;
if (coordinatorSecret) {
  assert(sdk.StrKey.isValidEd25519SecretSeed(coordinatorSecret), "VPAY_COORDINATOR_SECRET không hợp lệ");
  const derivedCoordinator = sdk.Keypair.fromSecret(coordinatorSecret).publicKey();
  if (coordinator) {
    assert.equal(coordinator, derivedCoordinator, "VPAY_COORDINATOR_ADDRESS không khớp VPAY_COORDINATOR_SECRET");
  }
  coordinator = derivedCoordinator;
}
assert(coordinator && sdk.StrKey.isValidEd25519PublicKey(coordinator), "Thiếu VPAY_COORDINATOR_SECRET hoặc VPAY_COORDINATOR_ADDRESS hợp lệ");
assert.notEqual(coordinator, admin, "Coordinator và Admin phải là hai ví riêng");
assert.notEqual(coordinator, usdcIssuer(), "Coordinator không được trùng issuer USDC");

async function verifyEscrowInstance(contractId, deployment) {
  const storedConfig = deployment?.storage()?.find((entry) => sdk.scValToNative(entry.key()) === "config");
  assert(storedConfig, "Không đọc được cấu hình escrow trên ledger");
  assert.deepEqual(sdk.scValToNative(storedConfig.val()), { admin, coordinator, token: tokenId });
  const version = await simulateCall(contractId, "version", coordinator);
  assert.equal(Number(version), 2, `Cần escrow version 2, nhận được ${String(version)}`);
  const isPaused = await simulateCall(contractId, "is_paused", coordinator);
  assert.equal(isPaused, false, `Contract ${contractId} đang bị tạm dừng (is_paused() === true)`);
}

if (checkOnly) {
  const configuredContractId = process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC?.trim() || "";
  if (configuredContractId) {
    new sdk.Contract(configuredContractId);
    const deployment = await instance(configuredContractId);
    assert(deployment, `Không tìm thấy contract ${configuredContractId} trên Testnet`);
    await verifyEscrowInstance(configuredContractId, deployment);
    console.log(`SOROBAN_ESCROW_CONTRACT_ID_USDC=${configuredContractId}`);
  } else {
    console.log("SOROBAN_ESCROW_CONTRACT_ID_USDC=(chưa cấu hình)");
  }
  console.log(`VPAY_TOKEN_SAC_ADDRESS=${tokenId}`);
  console.log("Testnet USDC check passed (dry-run)");
  process.exit(0);
}

assert(coordinatorSecret, "Thiếu VPAY_COORDINATOR_SECRET hợp lệ");
assert(deployerSecret && sdk.StrKey.isValidEd25519SecretSeed(deployerSecret), "Thiếu VPAY_TESTNET_DEPLOYER_SECRET hợp lệ");
const deployer = sdk.Keypair.fromSecret(deployerSecret);
assert.equal(new Set([deployer.publicKey(), coordinator, admin]).size, 3, "Cần ví deployer, coordinator và admin riêng");
assert.notEqual(deployer.publicKey(), usdcIssuer(), "Deployer không được trùng issuer USDC");

const wasm = await readFile(wasmPathArg || new URL("../target/wasm32v1-none/release/vpay_escrow.wasm", import.meta.url));
const wasmHash = sdk.hash(wasm);
const salt = sdk.hash(Buffer.concat([wasmHash, Buffer.from(`${tokenId}:${coordinator}:${admin}`)]));
const owner = new sdk.Address(deployer.publicKey());
const contractPreimage = sdk.xdr.HashIdPreimage.envelopeTypeContractId(
  new sdk.xdr.HashIdPreimageContractId({
    networkId: sdk.hash(Buffer.from(network)),
    contractIdPreimage: sdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(
      new sdk.xdr.ContractIdPreimageFromAddress({ address: owner.toScAddress(), salt }),
    ),
  }),
);
const contractId = sdk.StrKey.encodeContract(sdk.hash(contractPreimage.toXDR()));

async function submit(operation, label) {
  const sequence = await checkDeployerXlm(deployer.publicKey());
  const account = new sdk.Account(deployer.publicKey(), sequence);
  const raw = new sdk.TransactionBuilder(account, { fee: sdk.BASE_FEE, networkPassphrase: network })
    .addOperation(operation)
    .setTimeout(120)
    .build();
  const simulation = sdk.rpc.parseRawSimulation(await rpc("simulateTransaction", { transaction: raw.toXDR() }));
  assert(
    !simulation.restorePreamble,
    `Dữ liệu WASM/contract cần khôi phục (stellar contract restore) trước khi ${label}`,
  );
  assert(sdk.rpc.Api.isSimulationSuccess(simulation),
    `Mô phỏng ${label} thất bại${simulation.error ? `: ${simulation.error}` : ""}`);
  const transaction = sdk.rpc.assembleTransaction(raw, simulation).build();
  transaction.sign(deployer);
  const hash = transaction.hash().toString("hex");
  const { status } = await rpc("sendTransaction", { transaction: transaction.toXDR() });
  assert(["PENDING", "DUPLICATE"].includes(status), `RPC từ chối ${label} (${status}, ${hash})`);
  for (let attempt = 0; attempt < 25; attempt++) {
    const receipt = await rpc("getTransaction", { hash });
    if (receipt.status === "SUCCESS") return hash;
    assert.equal(receipt.status, "NOT_FOUND", `${label} thất bại (${hash})`);
    await delay(2000);
  }
  throw new Error(`Chưa xác nhận ${label} (${hash}). Có thể chạy lại với cùng WASM và ví.`);
}

let deployment = await instance(contractId);
if (!deployment) {
  await checkDeployerXlm(deployer.publicKey());
  const codeKey = sdk.xdr.LedgerKey.contractCode(new sdk.xdr.LedgerKeyContractCode({ hash: wasmHash }));
  const { entries } = await rpc("getLedgerEntries", { keys: [codeKey.toXDR("base64")] });
  if (!entries?.length) {
    console.log("WASM upload:", await submit(sdk.Operation.uploadContractWasm({ wasm }), "upload WASM"));
  }
  const constructorArgs = [tokenId, coordinator, admin].map((address) => new sdk.Address(address).toScVal());
  const operation = sdk.Operation.createCustomContract({ address: owner, wasmHash, salt, constructorArgs });
  console.log("Escrow deployment:", await submit(operation, "triển khai escrow"));
  deployment = await instance(contractId);
}
await verifyEscrowInstance(contractId, deployment);
console.log(`VPAY_TOKEN_SAC_ADDRESS=${tokenId}`);
console.log(`SOROBAN_ESCROW_CONTRACT_ID_USDC=${contractId}`);
