import { ApiError, insist, network, now } from "./common.mjs";

// Load the server-only SDK when an operation actually needs the network.
let client;
export async function stellar() {
  const contractId = process.env.SOROBAN_ESCROW_CONTRACT_ID,
    key = process.env.VPAY_COORDINATOR_SECRET;
  insist(
    contractId && key && process.env.VPAY_ADMIN_ADDRESS,
    503,
    "Chưa cấu hình escrow Testnet",
  );
  if (client) return client;
  const module = await import(/* webpackIgnore: true */ "@stellar/stellar-sdk");
  const sdk = module.default ?? module;
  const rpcUrl = "https://soroban-testnet.stellar.org";
  const server = new sdk.rpc.Server(rpcUrl, { timeout: 15000 });
  const contract = new sdk.Contract(contractId),
    coordinator = sdk.Keypair.fromSecret(key);
  const token = sdk.Asset.native().contractId(network);
  const endpointNetwork = await server.getNetwork();
  insist(endpointNetwork.passphrase === network, 503, "Stellar RPC sai mạng");
  const instance = await server.getContractData(
    contractId,
    sdk.xdr.ScVal.scvLedgerKeyContractInstance(),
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
      c.admin === process.env.VPAY_ADMIN_ADDRESS &&
      c.coordinator === coordinator.publicKey() &&
      c.token === token,
    503,
    "Cấu hình triển khai khác hợp đồng",
  );
  const bytes = (hex) => sdk.xdr.ScVal.scvBytes(Buffer.from(hex, "hex"));
  const addr = (a) => new sdk.Address(a).toScVal();
  const num = (n, type) => sdk.nativeToScVal(BigInt(n), { type });
  function argsFor(d, action, data) {
    const args = [bytes(d.id)];
    switch (action) {
      case "fund": {
        const fields = {
          amount: num(d.terms.amount, "i128"),
          buyer: addr(d.buyer),
          fund_until: num(d.reserved_until, "u64"),
          inspection: num(d.terms.inspection, "u64"),
          return_window: num(d.terms.return_window, "u64"),
          seller: addr(d.seller),
          ship_window: num(d.terms.ship_window, "u64"),
          terms: bytes(d.hash),
        };
        const entries = Object.entries(fields).map(
          ([key, val]) =>
            new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol(key), val }),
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
  async function rpc(method, params) {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    insist(res.ok, 503, "RPC chưa sẵn sàng");
    const data = await res.json();
    insist(data.result && !data.error, 503, "RPC chưa xác minh được kết quả");
    return data.result;
  }
  client = {
    contractId,
    operator: coordinator.publicKey(),
    async prepare(d, source, action, data) {
      const acct = await server.getAccount(source),
        args = argsFor(d, action, data);
      const raw = new sdk.TransactionBuilder(acct, {
        fee: sdk.BASE_FEE,
        networkPassphrase: network,
      })
        .addOperation(contract.call(action, ...args))
        .setTimeout(120)
        .build();
      const sim = await server.simulateTransaction(raw);
      insist(
        sdk.rpc.Api.isSimulationSuccess(sim) &&
          sim.result &&
          !sim.restorePreamble,
        409,
        "Mô phỏng thất bại hoặc cần phục hồi ledger",
      );
      if (action === "fund") {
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
              fn.functionName().toString() === "fund" &&
              fn.args().length === args.length &&
              fn.args().every((arg, i) => arg.toXDR().equals(args[i].toXDR())),
            409,
            "Quyền nạp ký quỹ không khớp",
          );
          sim.result.auth[index] = await sdk.authorizeEntry(
            entry,
            coordinator,
            sim.latestLedger + 30,
            network,
          );
          signed++;
        }
        insist(signed === 1, 409, "Thiếu xác thực điều khoản");
      }
      const tx = sdk.rpc.assembleTransaction(raw, sim).build();
      insist(BigInt(tx.fee) <= 1000000n, 409, "Phí mạng vượt giới hạn demo");
      const unsigned = tx.toXDR();
      if (source === coordinator.publicKey()) tx.sign(coordinator);
      return {
        hash: tx.hash().toString("hex"),
        xdr: unsigned,
        signed: source === coordinator.publicKey() ? tx.toXDR() : null,
        expires: Number(tx.timeBounds.maxTime),
      };
    },
    verify(envelope, intent) {
      let tx;
      try {
        tx = sdk.TransactionBuilder.fromXDR(envelope, network);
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
    },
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
      return res.events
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
      const source = await server.getAccount(coordinator.publicKey());
      const tx = new sdk.TransactionBuilder(source, {
        fee: sdk.BASE_FEE,
        networkPassphrase: network,
      })
        .addOperation(contract.call("exists", bytes(id)))
        .setTimeout(60)
        .build();
      const sim = await server.simulateTransaction(tx);
      return (
        sdk.rpc.Api.isSimulationSuccess(sim) &&
        !sim.restorePreamble &&
        sim.latestLedger >= minLedger &&
        sim.result &&
        sdk.scValToNative(sim.result.retval) === false
      );
    },
    async state(id) {
      const ledgerKey = sdk.xdr.LedgerKey.contractData(
        new sdk.xdr.LedgerKeyContractData({
          contract: contract.address().toScAddress(),
          key: bytes(id),
          durability: sdk.xdr.ContractDataDurability.persistent(),
        }),
      );
      const res = await server.getLedgerEntries(ledgerKey);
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
  return client;
}
