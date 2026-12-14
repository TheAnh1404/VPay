import {
  ApiError,
  DEFAULT_TESTNET_USDC_ISSUER,
  insist,
  networkPassphrase,
  now,
} from "./common.mjs";

const BASE_RESERVE_STROOPS = 5_000_000n;
const SCALE = 10_000_000n;

const clients = new Map();
let sdkPromise = null;
let horizonFetcher = null;
let classicSubmitter = null;
let juryContractProvider = null;

export function setHorizonFetcher(fn) {
  horizonFetcher = fn;
}

export function resetHorizonFetcher() {
  horizonFetcher = null;
}

export function setClassicSubmitter(fn) {
  classicSubmitter = fn;
}

export function resetClassicSubmitter() {
  classicSubmitter = null;
}

export function setJuryContractProvider(fn) {
  juryContractProvider = fn;
}

export function resetJuryContractProvider() {
  juryContractProvider = null;
}

export function resetStellarClients() {
  clients.clear();
}

async function loadSdk() {
  if (!sdkPromise) {
    sdkPromise = import(/* webpackIgnore: true */ "@stellar/stellar-sdk").then(
      (m) => m.default ?? m,
    );
  }
  return sdkPromise;
}

export function rpcUrl() {
  return (
    process.env.STELLAR_RPC_URL?.trim() || "https://soroban-testnet.stellar.org"
  );
}

export function rpcFallbackUrl() {
  return process.env.STELLAR_RPC_FALLBACK_URL?.trim() || "";
}

export function horizonUrl() {
  return (
    process.env.STELLAR_HORIZON_URL?.trim() ||
    "https://horizon-testnet.stellar.org"
  );
}

export function usdcIssuer() {
  return (
    process.env.VPAY_USDC_ISSUER?.trim() || DEFAULT_TESTNET_USDC_ISSUER
  );
}

export function maxTxFeeStroops() {
  const raw = process.env.MAX_TX_FEE_STROOPS?.trim() || "2000000";
  return BigInt(raw);
}

export function decimalToMinor(valStr) {
  const s = String(valStr ?? "0").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return "0";
  const [i, f = ""] = s.split(".");
  return (BigInt(i) * SCALE + BigInt((f + "0000000").slice(0, 7))).toString();
}

export function minorToDecimal(minorStr) {
  const v = BigInt(minorStr ?? "0");
  const intPart = v / SCALE;
  const fracPart = (v % SCALE).toString().padStart(7, "0");
  return `${intPart}.${fracPart}`;
}

export async function getContractRegistry() {
  const sdk = await loadSdk();
  const passphrase = networkPassphrase();
  const rawJson = process.env.VPAY_ESCROW_CONTRACTS?.trim();
  let entries;
  if (rawJson) {
    try {
      entries = JSON.parse(rawJson);
    } catch {
      throw new ApiError(503, "Cấu hình VPAY_ESCROW_CONTRACTS không hợp lệ");
    }
    insist(
      Array.isArray(entries) && entries.length > 0,
      503,
      "Danh sách contract trống",
    );
  } else {
    const usdcContract = process.env.SOROBAN_ESCROW_CONTRACT_ID_USDC?.trim();
    const legacyXlm = process.env.SOROBAN_ESCROW_CONTRACT_ID_XLM_LEGACY?.trim();
    const singleContract = process.env.SOROBAN_ESCROW_CONTRACT_ID?.trim();
    const singleAsset = process.env.VPAY_ESCROW_ASSET?.trim().toUpperCase() === "USDC" ? "USDC" : "XLM";
    insist(!usdcContract || usdcContract !== legacyXlm, 503, "USDC và XLM cần hai hợp đồng riêng");
    entries = [];
    if (usdcContract) entries.push({ contractId: usdcContract, assetCode: "USDC" });
    if (legacyXlm) {
      entries.push({ contractId: legacyXlm, assetCode: "XLM", status: "legacy_read_only" });
    }
    if (singleContract && !entries.some((entry) => entry.contractId === singleContract)) {
      entries.push({ contractId: singleContract, assetCode: singleAsset });
    }
  }

  return entries.map((e) => {
    const contractId = typeof e?.contractId === "string" ? e.contractId.trim() : "";
    insist(contractId.length > 0, 503, "Cấu hình hợp đồng thiếu contractId");
    const assetCode = String(e.assetCode || "XLM").toUpperCase();
    const assetType =
      e.assetType || (assetCode === "XLM" ? "native" : "credit_alphanum4");
    const issuer = assetType === "native" ? null : e.issuer || usdcIssuer();
    if (assetCode === "USDC") {
      insist(
        assetType === "credit_alphanum4" && issuer === usdcIssuer(),
        503,
        "Hợp đồng USDC phải dùng USDC đã cấu hình",
      );
    }
    const expectedTokenId =
      assetType === "native"
        ? sdk.Asset.native().contractId(passphrase)
        : new sdk.Asset(assetCode, issuer).contractId(passphrase);
    if (e.tokenContractId) {
      insist(
        e.tokenContractId === expectedTokenId,
        503,
        "Token SAC trong cấu hình không khớp tài sản",
      );
    }
    return {
      contractId,
      assetCode,
      assetType,
      issuer,
      tokenContractId: expectedTokenId,
      decimals: 7,
      status: e.status === "legacy_read_only" ? "legacy_read_only" : "active",
    };
  });
}

export async function resolveContractConfig(
  requestedAsset = null,
  explicitContractId = null,
) {
  const reg = await getContractRegistry();
  if (explicitContractId) {
    return reg.find((c) => c.contractId === explicitContractId) || null;
  }
  if (requestedAsset) {
    const upper = String(requestedAsset).toUpperCase();
    return (
      reg.find((c) => c.status === "active" && c.assetCode === upper) || null
    );
  }
  return (
    reg.find((c) => c.status === "active" && c.assetCode === "USDC") ||
    reg.find((c) => c.status === "active") ||
    reg[0] ||
    null
  );
}

export async function stellarPolicyInfo() {
  const sdk = await loadSdk();
  const passphrase = networkPassphrase();
  const issuer = usdcIssuer();
  const usdcTokenContract = new sdk.Asset("USDC", issuer).contractId(passphrase);
  let contracts = [];
  let registryError = null;
  try {
    contracts = await getContractRegistry();
  } catch (err) {
    registryError =
      err instanceof Error ? err.message : "Cấu hình hợp đồng Soroban không hợp lệ";
  }
  const active =
    contracts.find((c) => c.status === "active" && c.assetCode === "USDC") ||
    contracts.find((c) => c.status === "active") ||
    null;
  const usdcActive = contracts.some((c) => c.status === "active" && c.assetCode === "USDC");
  const xlmActive = contracts.some((c) => c.status === "active" && c.assetCode === "XLM");
  const juryContractId = process.env.SOROBAN_JURY_CONTRACT_ID?.trim() || "";
  return {
    networkPassphrase: passphrase,
    asset: active?.assetCode || "XLM",
    usdcIssuer: issuer,
    usdcTokenContract,
    activeContractId: active?.contractId || "",
    juryContractId,
    usdcActive,
    xlmActive,
    readiness: {
      hasActiveContract: Boolean(active),
      hasUsdcContract: usdcActive,
      hasXlmContract: xlmActive,
      hasJuryContract: Boolean(juryContractId),
      hasAdminAddress: Boolean(process.env.VPAY_ADMIN_ADDRESS?.trim()),
      hasCoordinatorSigner: Boolean(process.env.VPAY_COORDINATOR_SECRET?.trim()),
    },
    registryError,
    contracts,
  };
}

export async function fetchHorizonAccount(address, expectedIssuer = usdcIssuer()) {
  if (horizonFetcher) {
    return horizonFetcher(address, expectedIssuer);
  }
  const res = await fetch(`${horizonUrl()}/accounts/${address}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  insist(
    res.ok || res.status === 404,
    503,
    "Chưa đọc được số dư Stellar từ Horizon",
  );
  if (res.status === 404) {
    return {
      address,
      exists: false,
      asOfLedger: null,
      nativeBalanceStroops: "0",
      minReserveStroops: "0",
      nativeSellingLiabilitiesStroops: "0",
      spendableXlmStroops: "0",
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
    };
  }
  const acct = await res.json();
  const balances = Array.isArray(acct.balances) ? acct.balances : [];
  const native = balances.find((b) => b.asset_type === "native");
  const nativeBal = BigInt(decimalToMinor(native?.balance ?? "0"));
  const nativeSellLiab = BigInt(
    decimalToMinor(native?.selling_liabilities ?? "0"),
  );
  const entries =
    2 +
    Number(acct.subentry_count || 0) +
    Number(acct.num_sponsoring || 0) -
    Number(acct.num_sponsored || 0);
  const minReserve = BigInt(Math.max(2, entries)) * BASE_RESERVE_STROOPS;
  const spendableXlm =
    nativeBal > minReserve + nativeSellLiab
      ? nativeBal - minReserve - nativeSellLiab
      : 0n;

  const usdcLine = balances.find(
    (b) =>
      b.asset_type === "credit_alphanum4" &&
      b.asset_code === "USDC" &&
      b.asset_issuer === expectedIssuer,
  );
  const wrongIssuerUsdcCount = balances.filter(
    (b) =>
      (b.asset_type === "credit_alphanum4" ||
        b.asset_type === "credit_alphanum12") &&
      b.asset_code === "USDC" &&
      b.asset_issuer !== expectedIssuer,
  ).length;

  let usdcTrustline;
  if (!usdcLine) {
    usdcTrustline = {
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
    };
  } else {
    const bal = BigInt(decimalToMinor(usdcLine.balance ?? "0"));
    const limit = BigInt(decimalToMinor(usdcLine.limit ?? "0"));
    const buyLiab = BigInt(decimalToMinor(usdcLine.buying_liabilities ?? "0"));
    const sellLiab = BigInt(
      decimalToMinor(usdcLine.selling_liabilities ?? "0"),
    );
    const spendable = bal > sellLiab ? bal - sellLiab : 0n;
    const room = limit > bal + buyLiab ? limit - bal - buyLiab : 0n;
    usdcTrustline = {
      exists: true,
      authorized: usdcLine.is_authorized !== false,
      authorizedToMaintainLiabilities:
        usdcLine.is_authorized_to_maintain_liabilities === true,
      clawbackEnabled: usdcLine.is_clawback_enabled === true,
      balanceMinor: bal.toString(),
      limitMinor: limit.toString(),
      buyingLiabilitiesMinor: buyLiab.toString(),
      sellingLiabilitiesMinor: sellLiab.toString(),
      spendableMinor: spendable.toString(),
      receivingRoomMinor: room.toString(),
    };
  }

  return {
    address,
    exists: true,
    asOfLedger: acct.last_modified_ledger ? Number(acct.last_modified_ledger) : null,
    nativeBalanceStroops: nativeBal.toString(),
    minReserveStroops: minReserve.toString(),
    nativeSellingLiabilitiesStroops: nativeSellLiab.toString(),
    spendableXlmStroops: spendableXlm.toString(),
    wrongIssuerUsdcCount,
    usdcTrustline,
  };
}

export async function prepareChangeTrust(
  address,
  assetCode = "USDC",
  assetIssuer = usdcIssuer(),
) {
  insist(
    assetCode === "USDC" && assetIssuer === usdcIssuer(),
    400,
    "Chỉ hỗ trợ kích hoạt trustline USDC được cấu hình",
    "ISSUER_MISMATCH",
  );
  const acctInfo = await fetchHorizonAccount(address, assetIssuer);
  insist(
    acctInfo.exists,
    409,
    "Ví chưa được kích hoạt trên Stellar",
    "ACCOUNT_NOT_FOUND_BUYER",
  );
  const feeReserveNeeded = acctInfo.usdcTrustline.exists
    ? 1000n
    : BASE_RESERVE_STROOPS + 1000n;
  insist(
    BigInt(acctInfo.spendableXlmStroops) >= feeReserveNeeded,
    409,
    "Số dư XLM khả dụng không đủ cho mức dự trữ 0,5 XLM và phí mạng",
    "INSUFFICIENT_XLM_RESERVE_OR_FEE",
  );

  const sdk = await loadSdk();
  const passphrase = networkPassphrase();
  const hServer = new sdk.Horizon.Server(horizonUrl(), { timeout: 15000 });
  const account = await hServer.loadAccount(address);
  const tx = new sdk.TransactionBuilder(account, {
    fee: String(Math.max(1000, Number(sdk.BASE_FEE))),
    networkPassphrase: passphrase,
  })
    .addOperation(
      sdk.Operation.changeTrust({
        asset: new sdk.Asset(assetCode, assetIssuer),
      }),
    )
    .setTimeout(120)
    .build();

  return {
    hash: tx.hash().toString("hex"),
    xdr: tx.toXDR(),
    expires: Number(tx.timeBounds.maxTime),
    assetCode,
    assetIssuer,
    reserveImpactStroops: acctInfo.usdcTrustline.exists
      ? "0"
      : BASE_RESERVE_STROOPS.toString(),
    feeStroops: String(tx.fee),
  };
}

export async function submitChangeTrust(actor, hash, signedXdr) {
  const sdk = await loadSdk();
  const passphrase = networkPassphrase();
  let tx;
  try {
    tx = sdk.TransactionBuilder.fromXDR(signedXdr, passphrase);
  } catch {
    throw new ApiError(400, "XDR không hợp lệ");
  }
  const op = tx?.operations?.[0];
  const expectedIssuer = usdcIssuer();
  insist(
    tx instanceof sdk.Transaction &&
      tx.source === actor &&
      tx.hash().toString("hex") === hash &&
      tx.operations.length === 1 &&
      op?.type === "changeTrust" &&
      op.line?.code === "USDC" &&
      op.line?.issuer === expectedIssuer &&
      BigInt(decimalToMinor(op.limit ?? "0")) > 0n &&
      tx.signatures.some((sig) =>
        sdk.Keypair.fromPublicKey(actor).verify(tx.hash(), sig.signature()),
      ),
    400,
    "Giao dịch changeTrust đã ký không khớp tài sản USDC đã cấu hình",
  );

  if (classicSubmitter) {
    return classicSubmitter(tx, signedXdr);
  }
  const hServer = new sdk.Horizon.Server(horizonUrl(), { timeout: 20000 });
  try {
    const res = await hServer.submitTransaction(tx);
    return {
      hash: res.hash || hash,
      status: res.successful === false ? "Failed" : "Confirmed",
      ledger: res.ledger,
    };
  } catch (err) {
    const resultXdr = err?.response?.data?.extras?.result_xdr;
    return {
      hash,
      status: "Failed",
      errorResultXdr: resultXdr || err?.message || "submit_failed",
    };
  }
}

export async function coordinatorXlmStatus() {
  const key = process.env.VPAY_COORDINATOR_SECRET?.trim();
  if (!key) return null;
  const sdk = await loadSdk();
  const coordinator = sdk.Keypair.fromSecret(key);
  const info = await fetchHorizonAccount(coordinator.publicKey());
  const minRequired = BigInt(
    process.env.VPAY_COORDINATOR_MIN_XLM_STROOPS || "50000000",
  );
  return {
    address: coordinator.publicKey(),
    exists: info.exists,
    spendableXlmStroops: info.spendableXlmStroops,
    lowBalance: !info.exists || BigInt(info.spendableXlmStroops) < minRequired,
    minRequiredStroops: minRequired.toString(),
  };
}

async function createRpcRuntime(sdk, passphrase, coordinator, adminAddr) {
  const primaryRpc = rpcUrl();
  const fallbackRpc = rpcFallbackUrl();
  const rpcEndpoints =
    fallbackRpc && fallbackRpc !== primaryRpc
      ? [primaryRpc, fallbackRpc]
      : [primaryRpc];

  const isLoopbackHttp = (url) => {
    try {
      const parsed = new URL(url);
      return (
        parsed.protocol === "http:" &&
        (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
      );
    } catch {
      return false;
    }
  };

  const servers = rpcEndpoints.map(
    (url) =>
      new sdk.rpc.Server(url, {
        timeout: 15000,
        allowHttp: isLoopbackHttp(url),
      }),
  );

  async function withRpcServer(op) {
    let lastErr;
    for (const srv of servers) {
      try {
        return await op(srv);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  function formatRpcError(errObj) {
    if (!errObj || typeof errObj !== "object") {
      return { detail: "", errorCode: "RPC_ERROR" };
    }
    const code =
      typeof errObj.code === "number" || typeof errObj.code === "string"
        ? String(errObj.code).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24)
        : "";
    const rawMsg = typeof errObj.message === "string" ? errObj.message : "";
    const cleanMsg = rawMsg
      .replace(/S[A-Z2-7]{55}/g, "[redacted]")
      .replace(/https?:\/\/\S+/gi, "[url]")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, 120);
    const parts = [code ? `code ${code}` : "", cleanMsg].filter(Boolean);
    return {
      detail: parts.join(": "),
      errorCode: code ? `RPC_ERROR_${code.replace(/^-/, "NEG_")}` : "RPC_ERROR",
    };
  }

  async function rpc(method, params) {
    let lastErr;
    for (const url of rpcEndpoints) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
          lastErr = new ApiError(
            503,
            `RPC chưa sẵn sàng (HTTP ${res.status})`,
            `RPC_HTTP_${res.status}`,
          );
          continue;
        }
        const data = await res.json();
        if (data.error) {
          const { detail, errorCode } = formatRpcError(data.error);
          lastErr = new ApiError(
            503,
            detail
              ? `RPC chưa xác minh được kết quả (${detail})`
              : "RPC chưa xác minh được kết quả",
            errorCode,
          );
          continue;
        }
        if (!data.result) {
          lastErr = new ApiError(
            503,
            "RPC chưa xác minh được kết quả",
            "RPC_EMPTY_RESULT",
          );
          continue;
        }
        return data.result;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr instanceof ApiError
      ? lastErr
      : new ApiError(503, "RPC chưa sẵn sàng", "RPC_UNAVAILABLE");
  }

  async function verifyContractConfig(contractId, expectedTokenContractId) {
    const endpointNetwork = await withRpcServer((s) => s.getNetwork());
    insist(
      endpointNetwork.passphrase === passphrase,
      503,
      "Stellar RPC sai mạng",
    );
    const instance = await withRpcServer((s) =>
      s.getContractData(
        contractId,
        sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
      ),
    );
    const item = instance.val
      .contractData()
      .val()
      .instance()
      .storage()
      .find((k) => sdk.scValToNative(k.key()) === "config");
    const c = item && sdk.scValToNative(item.val());
    insist(
      c &&
        c.admin === adminAddr &&
        c.coordinator === coordinator.publicKey() &&
        c.token === expectedTokenContractId,
      503,
      "Cấu hình triển khai khác hợp đồng",
    );
  }

  async function buildAndSimulate(contract, source, action, args, txTimeout = 120) {
    const buildRaw = async () => {
      const acct = await withRpcServer((s) => s.getAccount(source));
      return new sdk.TransactionBuilder(acct, {
        fee: sdk.BASE_FEE,
        networkPassphrase: passphrase,
      })
        .addOperation(contract.call(action, ...args))
        .setTimeout(txTimeout)
        .build();
    };

    let raw = await buildRaw();
    let sim = await withRpcServer((s) => s.simulateTransaction(raw));

    if (sdk.rpc.Api.isSimulationSuccess(sim) && sim.restorePreamble) {
      try {
        const coordAcct = await withRpcServer((s) =>
          s.getAccount(coordinator.publicKey()),
        );
        const restoreFee = String(
          BigInt(sdk.BASE_FEE) + BigInt(sim.restorePreamble.minResourceFee || "0"),
        );
        const restoreTx = new sdk.TransactionBuilder(coordAcct, {
          fee: restoreFee,
          networkPassphrase: passphrase,
        })
          .setSorobanData(sim.restorePreamble.transactionData.build())
          .addOperation(sdk.Operation.restoreFootprint({}))
          .setTimeout(60)
          .build();
        restoreTx.sign(coordinator);
        const restoreSend = await rpc("sendTransaction", {
          transaction: restoreTx.toXDR(),
        });
        if (restoreSend?.status !== "ERROR") {
          const rHash = restoreTx.hash().toString("hex");
          for (let attempt = 0; attempt < 15; attempt++) {
            const st = await rpc("getTransaction", { hash: rHash }).catch(() => ({
              status: "NOT_FOUND",
            }));
            if (st?.status === "SUCCESS") break;
            if (st?.status === "FAILED") break;
            await new Promise((r) => setTimeout(r, 1500));
          }
          raw = await buildRaw();
          sim = await withRpcServer((s) => s.simulateTransaction(raw));
        }
      } catch {
        // Fall through to RESTORE_REQUIRED check below if automatic restore fails.
      }
    }

    if (sdk.rpc.Api.isSimulationSuccess(sim) && sim.restorePreamble) {
      throw new ApiError(
        409,
        "Dữ liệu hợp đồng cần phục hồi trước khi thực thi",
        "RESTORE_REQUIRED",
      );
    }
    const simErrorDetail = !sdk.rpc.Api.isSimulationSuccess(sim) && typeof sim?.error === "string"
      ? sim.error
          .replace(/S[A-Z2-7]{55}/g, "[redacted]")
          .replace(/https?:\/\/\S+/gi, "[url]")
          .replace(/[\r\n\t]+/g, " ")
          .trim()
          .slice(0, 160)
      : null;
    insist(
      sdk.rpc.Api.isSimulationSuccess(sim) && sim.result,
      409,
      simErrorDetail
        ? `Mô phỏng thất bại (${simErrorDetail})`
        : "Mô phỏng thất bại hoặc cần phục hồi ledger",
      "SIMULATION_FAILED",
      simErrorDetail ? { simulationError: simErrorDetail } : null,
    );
    return { raw, sim };
  }

  async function authorizeCoordinatorEntry(
    sim,
    contractId,
    fnName,
    args,
    authLedgerWindow,
    mismatchMessage,
  ) {
    let signed = 0;
    for (const [index, entry] of sim.result.auth.entries()) {
      if (
        entry.credentials().switch().name ===
        "sorobanCredentialsSourceAccount"
      )
        continue;
      const root = entry.rootInvocation(),
        fn = root.function().contractFn();
      insist(
        sdk.Address.fromScAddress(
          entry.credentials().address().address(),
        ).toString() === coordinator.publicKey() &&
          root.subInvocations().length === 0 &&
          sdk.Address.fromScAddress(fn.contractAddress()).toString() ===
            contractId &&
          fn.functionName().toString() === fnName &&
          fn.args().length === args.length &&
          fn.args().every((arg, i) => arg.toXDR().equals(args[i].toXDR())),
        409,
        mismatchMessage,
      );
      sim.result.auth[index] = await sdk.authorizeEntry(
        entry,
        coordinator,
        sim.latestLedger + authLedgerWindow,
        passphrase,
      );
      signed++;
    }
    insist(signed === 1, 409, "Thiếu xác thực điều khoản");
  }

  function finalizeTx(raw, sim, source) {
    const tx = sdk.rpc.assembleTransaction(raw, sim).build();
    insist(
      BigInt(tx.fee) <= maxTxFeeStroops(),
      409,
      "Phí mạng vượt giới hạn cấu hình",
    );
    const unsigned = tx.toXDR();
    if (source === coordinator.publicKey()) tx.sign(coordinator);
    return {
      hash: tx.hash().toString("hex"),
      xdr: unsigned,
      signed: source === coordinator.publicKey() ? tx.toXDR() : null,
      expires: Number(tx.timeBounds.maxTime),
      feeStroops: String(tx.fee),
    };
  }

  function verifyEnvelope(envelope, intent) {
    let tx;
    try {
      tx = sdk.TransactionBuilder.fromXDR(envelope, passphrase);
    } catch {
      throw new ApiError(400, "XDR không hợp lệ");
    }
    insist(
      tx instanceof sdk.Transaction &&
        tx.source === intent.actor &&
        tx.hash().toString("hex") === intent.hash &&
        tx.signatures.some((sig) =>
          sdk.Keypair.fromPublicKey(intent.actor).verify(
            tx.hash(),
            sig.signature(),
          ),
        ),
      400,
      "Giao dịch đã ký khác lệnh đã lưu",
    );
  }

  return {
    rpcEndpoints,
    withRpcServer,
    rpc,
    verifyContractConfig,
    buildAndSimulate,
    authorizeCoordinatorEntry,
    finalizeTx,
    verifyEnvelope,
  };
}

export async function stellar(requestedContractId = null, requestedAsset = null) {
  const key = process.env.VPAY_COORDINATOR_SECRET?.trim();
  const adminAddr = process.env.VPAY_ADMIN_ADDRESS?.trim();
  const cfg = await resolveContractConfig(requestedAsset, requestedContractId);
  const contractId = cfg?.contractId;

  insist(
    contractId && key && adminAddr,
    503,
    "Chưa cấu hình escrow Testnet",
  );

  const sdk = await loadSdk();
  const passphrase = networkPassphrase();
  const coordinator = sdk.Keypair.fromSecret(key);
  const primaryRpc = rpcUrl();
  const fallbackRpc = rpcFallbackUrl();
  const rpcEndpoints =
    fallbackRpc && fallbackRpc !== primaryRpc
      ? [primaryRpc, fallbackRpc]
      : [primaryRpc];
  const cacheKey = `${passphrase}|${rpcEndpoints.join(",")}|${contractId}|${adminAddr}|${coordinator.publicKey()}`;
  if (clients.has(cacheKey)) return clients.get(cacheKey);

  const runtime = await createRpcRuntime(sdk, passphrase, coordinator, adminAddr);
  const { withRpcServer, rpc } = runtime;
  const contract = new sdk.Contract(contractId);
  await runtime.verifyContractConfig(contractId, cfg.tokenContractId);

  const bytes = (hex) => sdk.xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));
  const addr = (a) => new sdk.Address(a).toScVal();
  const num = (n, type) => sdk.nativeToScVal(BigInt(n), { type });

  function argsFor(d, action, data) {
    const args = [bytes(d.id)];
    switch (action) {
      case "fund": {
        const fields = {
          amount: num(data.amountMinor ?? d.amount_minor ?? d.terms.amount, "i128"),
          buyer: addr(d.buyer),
          fund_until: num(data.fundUntil ?? d.reserved_until, "u64"),
          inspection: num(d.terms.inspection, "u64"),
          return_window: num(d.terms.return_window, "u64"),
          seller: addr(d.seller),
          ship_window: num(d.terms.ship_window, "u64"),
          terms: bytes(data.termsHash ?? d.hash),
        };
        const entries = Object.entries(fields).map(
          ([k, val]) =>
            new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol(k), val }),
        );
        args.push(sdk.xdr.ScVal.scvMap(entries));
        break;
      }
      case "release":
        args.push(sdk.nativeToScVal(data.early));
        break;
      case "cancel":
      case "shipped":
      case "delivered":
        args.push(num(data.at, "u64"));
        break;
      case "dispute":
        args.push(addr(data.who), bytes(data.digest));
        break;
      case "claim":
        args.push(addr(data.party));
        break;
      case "incident":
        args.push(sdk.xdr.ScVal.scvU32(d.revision), bytes(data.digest));
        break;
      case "assign":
        args.push(sdk.xdr.ScVal.scvU32(d.revision), addr(data.resolver));
        break;
      case "decide":
        args.push(
          sdk.xdr.ScVal.scvU32(d.revision),
          bytes(data.digest),
          num(data.buyerShare, "i128"),
          sdk.nativeToScVal(data.needsReturn),
        );
        break;
      case "request_cancel":
      case "maintain":
        break;
      default:
        throw new ApiError(400, "Lệnh contract không hợp lệ");
    }
    return args;
  }

  const client = {
    contractId,
    assetCode: cfg.assetCode,
    assetType: cfg.assetType,
    issuer: cfg.issuer,
    tokenContractId: cfg.tokenContractId,
    statusMode: cfg.status,
    operator: coordinator.publicKey(),
    async prepare(d, source, action, data) {
      let txTimeout = 120;
      let authLedgerWindow = 30;
      if (action === "fund" && data?.fundUntil) {
        const remaining = Number(data.fundUntil) - now();
        insist(
          remaining >= 30,
          409,
          "Báo giá hoặc giữ chỗ sắp hết hạn, vui lòng lấy báo giá mới",
          "QUOTE_EXPIRED",
        );
        txTimeout = Math.min(120, remaining);
        authLedgerWindow = Math.max(1, Math.min(30, Math.floor(remaining / 5)));
      }
      const args = argsFor(d, action, data);
      const { raw, sim } = await runtime.buildAndSimulate(
        contract,
        source,
        action,
        args,
        txTimeout,
      );
      if (action === "fund") {
        await runtime.authorizeCoordinatorEntry(
          sim,
          contractId,
          "fund",
          args,
          authLedgerWindow,
          "Quyền nạp ký quỹ không khớp",
        );
      }
      return runtime.finalizeTx(raw, sim, source);
    },
    verify: runtime.verifyEnvelope,
    send: (xdr) => rpc("sendTransaction", { transaction: xdr }),
    status: (hash) => rpc("getTransaction", { hash }),
    async receipts(id, startLedger, endLedger) {
      const topics = [
        sdk.xdr.ScVal.scvSymbol("escrow").toXDR("base64"),
        bytes(id).toXDR("base64"),
      ];
      const filters = [
        { type: "contract", contractIds: [contractId], topics: [topics] },
      ];
      const res = await rpc("getEvents", {
        startLedger,
        endLedger: endLedger + 1,
        filters,
        pagination: { limit: 200 },
      });
      return (res.events ?? [])
        .filter(
          (ev) =>
            ev.contractId === contractId &&
            ev.type === "contract" &&
            ev.inSuccessfulContractCall !== false &&
            ev.topic?.length === 2 &&
            ev.topic.every((v, i) => v === topics[i]) &&
            /^[0-9a-f]{64}$/.test(ev.txHash),
        )
        .map((ev) => {
          const [revision, phase] = sdk.scValToNative(
            sdk.xdr.ScVal.fromXDR(ev.value, "base64"),
          );
          return {
            revision,
            phase,
            hash: ev.txHash,
            ledger: ev.ledger,
            at: Math.floor(Date.parse(ev.ledgerClosedAt) / 1000),
          };
        });
    },
    async absentAfter(id, minLedger) {
      // A bare missing ledger entry may be archived. A contract read also exercises restoration.
      const source = await withRpcServer((s) =>
        s.getAccount(coordinator.publicKey()),
      );
      const tx = new sdk.TransactionBuilder(source, {
        fee: sdk.BASE_FEE,
        networkPassphrase: passphrase,
      })
        .addOperation(contract.call("exists", bytes(id)))
        .setTimeout(60)
        .build();
      const sim = await withRpcServer((s) => s.simulateTransaction(tx));
      return (
        sdk.rpc.Api.isSimulationSuccess(sim) &&
        !sim.restorePreamble &&
        sim.latestLedger >= minLedger &&
        sim.result &&
        sdk.scValToNative(sim.result.retval) === false
      );
    },
    async unclaimed(id, buyer, seller, minLedger) {
      const source = await withRpcServer((s) => s.getAccount(coordinator.publicKey()));
      const reads = await Promise.all([buyer, seller].map(async (party) => {
        const tx = new sdk.TransactionBuilder(source, {
          fee: sdk.BASE_FEE,
          networkPassphrase: passphrase,
        })
          .addOperation(contract.call("unclaimed", bytes(id), addr(party)))
          .setTimeout(60)
          .build();
        const sim = await withRpcServer((s) => s.simulateTransaction(tx));
        insist(
          sdk.rpc.Api.isSimulationSuccess(sim) && sim.result && !sim.restorePreamble &&
            sim.latestLedger >= minLedger,
          503,
          "Chưa xác minh được khoản tiền chờ nhận trên Stellar",
          "PAYOUT_RECONCILIATION_REQUIRED",
        );
        const value = sdk.scValToNative(sim.result.retval);
        insist(typeof value === "bigint" && value >= 0n, 503, "Số tiền chờ nhận không hợp lệ");
        return [value.toString(), sim.latestLedger];
      }));
      return {
        buyer: reads[0][0],
        seller: reads[1][0],
        ledger: Math.min(reads[0][1], reads[1][1]),
      };
    },
    async state(id) {
      const ledgerKey = sdk.xdr.LedgerKey.contractData(
        new sdk.xdr.LedgerKeyContractData({
          contract: contract.address().toScAddress(),
          key: bytes(id),
          durability: sdk.xdr.ContractDataDurability.persistent(),
        }),
      );
      const res = await withRpcServer((s) => s.getLedgerEntries(ledgerKey));
      return {
        ledger: res.latestLedger,
        modified: res.entries[0]?.lastModifiedLedgerSeq,
        liveUntil: res.entries[0]?.liveUntilLedgerSeq,
        escrow: res.entries[0]
          ? sdk.scValToNative(res.entries[0].val.contractData().val())
          : null,
      };
    },
  };
  clients.set(cacheKey, client);
  return client;
}

/**
 * Create or return a cached Soroban client for VPayJuryContract.
 */
export async function juryContract(requestedContractId = null) {
  if (juryContractProvider) {
    return juryContractProvider(requestedContractId);
  }
  const key = process.env.VPAY_COORDINATOR_SECRET?.trim();
  const adminAddr = process.env.VPAY_ADMIN_ADDRESS?.trim();
  const contractId =
    (typeof requestedContractId === "string" ? requestedContractId.trim() : "") ||
    process.env.SOROBAN_JURY_CONTRACT_ID?.trim() ||
    "";

  insist(
    contractId && key && adminAddr,
    503,
    "Chưa cấu hình hợp đồng Hội đồng Thẩm phán trên Soroban",
    "JURY_CONTRACT_UNCONFIGURED",
  );

  const sdk = await loadSdk();
  const passphrase = networkPassphrase();
  const issuer = usdcIssuer();
  const usdcTokenContract = new sdk.Asset("USDC", issuer).contractId(passphrase);
  const coordinator = sdk.Keypair.fromSecret(key);
  const primaryRpc = rpcUrl();
  const fallbackRpc = rpcFallbackUrl();
  const rpcEndpoints =
    fallbackRpc && fallbackRpc !== primaryRpc
      ? [primaryRpc, fallbackRpc]
      : [primaryRpc];
  const cacheKey = `jury|${passphrase}|${rpcEndpoints.join(",")}|${contractId}|${adminAddr}|${coordinator.publicKey()}|${usdcTokenContract}`;
  if (clients.has(cacheKey)) return clients.get(cacheKey);

  const runtime = await createRpcRuntime(sdk, passphrase, coordinator, adminAddr);
  const { withRpcServer, rpc } = runtime;
  const contract = new sdk.Contract(contractId);
  await runtime.verifyContractConfig(contractId, usdcTokenContract);

  const bytes = (hex) => sdk.xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));
  const addr = (a) => new sdk.Address(a).toScVal();
  const num = (n, type) => sdk.nativeToScVal(BigInt(n), { type });

  function argsFor(caseIdHex, action, data = {}) {
    insist(
      typeof caseIdHex === "string" && /^[0-9a-f]{64}$/i.test(caseIdHex),
      400,
      "caseIdHex phải là chuỗi hex 32-byte",
    );
    const args = [bytes(caseIdHex)];
    switch (action) {
      case "cast_vote":
        args.push(addr(data.juror), bytes(data.commitment));
        break;
      case "stake_vote":
        args.push(
          addr(data.juror),
          num(data.amount, "i128"),
          bytes(data.commitment),
        );
        break;
      case "deposit_fee_pool":
        args.push(addr(data.payer), num(data.amount, "i128"));
        break;
      case "reveal_and_settle": {
        const reveals = Array.isArray(data.reveals) ? data.reveals : [];
        const revealScVals = reveals.map((r) =>
          sdk.xdr.ScVal.scvMap([
            new sdk.xdr.ScMapEntry({
              key: sdk.xdr.ScVal.scvSymbol("juror"),
              val: addr(r.juror),
            }),
            new sdk.xdr.ScMapEntry({
              key: sdk.xdr.ScVal.scvSymbol("salt"),
              val: bytes(r.salt),
            }),
            new sdk.xdr.ScMapEntry({
              key: sdk.xdr.ScVal.scvSymbol("side"),
              val: sdk.xdr.ScVal.scvU32(Number(r.side)),
            }),
          ]),
        );
        args.push(sdk.xdr.ScVal.scvVec(revealScVals));
        break;
      }
      case "claim":
        args.push(addr(data.juror));
        break;
      case "maintain":
        break;
      default:
        throw new ApiError(400, "Lệnh hợp đồng hội đồng không hợp lệ");
    }
    return args;
  }

  const client = {
    contractId,
    assetCode: "USDC",
    issuer,
    tokenContractId: usdcTokenContract,
    operator: coordinator.publicKey(),
    async prepare(caseIdHex, source, action, data = {}) {
      const args = argsFor(caseIdHex, action, data);
      const { raw, sim } = await runtime.buildAndSimulate(
        contract,
        source,
        action,
        args,
        120,
      );
      if (
        action === "cast_vote" ||
        action === "stake_vote" ||
        (action === "deposit_fee_pool" && source !== coordinator.publicKey())
      ) {
        await runtime.authorizeCoordinatorEntry(
          sim,
          contractId,
          action,
          args,
          30,
          action === "cast_vote" || action === "stake_vote"
            ? "Quyền xác thực phiếu bầu không khớp"
            : "Quyền xác thực nạp quỹ trọng tài không khớp",
        );
      }
      return runtime.finalizeTx(raw, sim, source);
    },
    verify: runtime.verifyEnvelope,
    send: (xdr) => rpc("sendTransaction", { transaction: xdr }),
    status: (hash) => rpc("getTransaction", { hash }),
    async getCase(caseIdHex) {
      insist(
        typeof caseIdHex === "string" && /^[0-9a-f]{64}$/i.test(caseIdHex),
        400,
        "caseIdHex phải là chuỗi hex 32-byte",
      );
      const caseKey = sdk.xdr.ScVal.scvVec([
        sdk.xdr.ScVal.scvSymbol("Case"),
        bytes(caseIdHex),
      ]);
      const ledgerKey = sdk.xdr.LedgerKey.contractData(
        new sdk.xdr.LedgerKeyContractData({
          contract: contract.address().toScAddress(),
          key: caseKey,
          durability: sdk.xdr.ContractDataDurability.persistent(),
        }),
      );
      const res = await withRpcServer((s) => s.getLedgerEntries(ledgerKey));
      const entry = res.entries?.[0];
      return {
        ledger: res.latestLedger,
        modified: entry?.lastModifiedLedgerSeq,
        liveUntil: entry?.liveUntilLedgerSeq,
        caseState: entry
          ? sdk.scValToNative(entry.val.contractData().val())
          : null,
      };
    },
    async claimable(caseIdHex, jurorAddress) {
      const source = await withRpcServer((s) =>
        s.getAccount(coordinator.publicKey()),
      );
      const tx = new sdk.TransactionBuilder(source, {
        fee: sdk.BASE_FEE,
        networkPassphrase: passphrase,
      })
        .addOperation(
          contract.call("claimable", bytes(caseIdHex), addr(jurorAddress)),
        )
        .setTimeout(60)
        .build();
      const sim = await withRpcServer((s) => s.simulateTransaction(tx));
      insist(
        sdk.rpc.Api.isSimulationSuccess(sim) &&
          sim.result &&
          !sim.restorePreamble,
        503,
        "Chưa đọc được số dư có thể nhận trên hợp đồng hội đồng",
      );
      const value = sdk.scValToNative(sim.result.retval);
      insist(
        typeof value === "bigint" && value >= 0n,
        503,
        "Số tiền có thể nhận không hợp lệ",
      );
      return value.toString();
    },
  };
  clients.set(cacheKey, client);
  return client;
}
