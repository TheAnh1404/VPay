import type {
  PrepareActionCommand,
  PreparedIntent,
  StellarNetwork,
  StellarWalletState,
  SubmitTxResult,
} from "@/types/vpay";

type WalletError = { error?: { message: string } };
interface Varial {
  isConnected(): Promise<{ isConnected: boolean } & WalletError>;
  requestAccess(): Promise<{ address: string } & WalletError>;
  getNetworkDetails(): Promise<{ networkPassphrase: string } & WalletError>;
  signMessage(
    message: string,
    options: { address: string }
  ): Promise<
    { signedMessage: string | null; signerAddress: string } & WalletError
  >;
  signTransaction(
    xdr: string,
    options: { address: string; networkPassphrase: string }
  ): Promise<{ signedTxXdr: string; signerAddress: string } & WalletError>;
  disconnect(): Promise<WalletError>;
}

declare global {
  interface Window {
    freighterApi?: Varial;
  }
}

export const STELLAR_TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
let loading: Promise<Varial> | undefined;

async function varial(): Promise<Varial> {
  if (typeof window === "undefined") {
    throw new Error("Chỉ kết nối ví Varial trên trình duyệt");
  }
  if (window.freighterApi) return window.freighterApi;
  if (!loading) {
    loading = new Promise<Varial>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://unpkg.com/@stellar/varial-sdk@7.0.0/build/index.min.js";
      s.async = true;
      s.onload = () =>
        window.freighterApi
          ? resolve(window.freighterApi)
          : reject(new Error("SDK Varial chưa sẵn sàng"));
      s.onerror = () => reject(new Error("Không tải được SDK Varial"));
      document.head.appendChild(s);
    }).catch((err) => {
      loading = undefined;
      throw err;
    });
  }
  return loading;
}

export class ApiFailure extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiFailure";
    this.status = status;
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const cleanPath = path.replace(/^(?:\/?api\/v1)?\/+/i, "");
  const res = await fetch("/api/v1/" + cleanPath, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => {
    throw new ApiFailure(res.ok ? 502 : res.status, "Backend chưa sẵn sàng");
  });
  if (!res.ok) {
    throw new ApiFailure(res.status, data.error || "Yêu cầu thất bại");
  }
  return data;
}

async function checkNetwork(wallet: Varial) {
  const net = await wallet.getNetworkDetails();
  if (net.error || net.networkPassphrase !== STELLAR_TESTNET_PASSPHRASE) {
    throw new Error("Hãy chuyển Varial sang Stellar Testnet");
  }
}

function state(address: string | null): StellarWalletState {
  return {
    connected: !!address,
    provider: address ? "FREIGHTER" : null,
    address,
    network: "TESTNET",
    xlmBalance: null,
    usdcBalance: null,
  };
}

export const stellarService = {
  getContractAddress: () =>
    process.env.NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID || "",

  getNetwork: (): StellarNetwork => "TESTNET",

  getExplorerTxUrl: (hash: string, net: StellarNetwork = "TESTNET") =>
    "https://stellar.expert/explorer/" +
    (net === "PUBLIC" ? "public" : "testnet") +
    "/tx/" +
    hash,

  getExplorerContractUrl: (
    id = process.env.NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID || "",
    net: StellarNetwork = "TESTNET"
  ) =>
    "https://stellar.expert/explorer/" +
    (net === "PUBLIC" ? "public" : "testnet") +
    "/contract/" +
    id,

  getEvidenceDownloadUrl: (dealId: string, fileId: string) =>
    "/api/v1/transactions/" +
    encodeURIComponent(dealId) +
    "/evidence/" +
    encodeURIComponent(fileId),

  async getWalletState(): Promise<StellarWalletState> {
    const res = await fetch("/api/v1/me", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.status === 401) return state(null);
    if (!res.ok) throw new Error("Không đọc được phiên đăng nhập");
    const me = await res.json();
    return state(me.address);
  },

  async connectWallet(
    _provider: "FREIGHTER" = "FREIGHTER"
  ): Promise<StellarWalletState> {
    const w = await varial();
    if (!(await w.isConnected()).isConnected) {
      throw new Error("Cần cài đặt hoặc mở khóa ví Varial (Freighter)");
    }
    const a = await w.requestAccess();
    if (a.error || !a.address) {
      throw new Error(a.error?.message || "Chưa cấp quyền kết nối");
    }
    await checkNetwork(w);
    const c = await api<{ id: string; message: string }>("auth/challenge", {
      address: a.address,
    });
    const sig = await w.signMessage(c.message, { address: a.address });
    if (sig.error || !sig.signedMessage || sig.signerAddress !== a.address) {
      throw new Error(sig.error?.message || "Chữ ký ví không hợp lệ");
    }
    await api("auth/verify", { id: c.id, signature: sig.signedMessage });
    return state(a.address);
  },

  async disconnectWallet(): Promise<StellarWalletState> {
    await api("auth/logout", {});
    if (typeof window !== "undefined" && window.freighterApi?.disconnect) {
      await window.freighterApi.disconnect().catch(() => {});
    }
    return state(null);
  },

  async invoke(
    id: string,
    address: string,
    command: PrepareActionCommand | Record<string, unknown>
  ): Promise<PreparedIntent | SubmitTxResult> {
    const w = await varial();
    await checkNetwork(w);
    const intent = await api<PreparedIntent>(
      "transactions/" + encodeURIComponent(id) + "/prepare",
      command
    );
    if (!intent.xdr) return intent;
    const sig = await w.signTransaction(intent.xdr, {
      address,
      networkPassphrase: STELLAR_TESTNET_PASSPHRASE,
    });
    if (sig.error || !sig.signedTxXdr || sig.signerAddress !== address) {
      throw new Error(sig.error?.message || "Ví chưa ký giao dịch");
    }
    return api<SubmitTxResult>(
      "transactions/" + encodeURIComponent(id) + "/submit",
      { hash: intent.hash, signedXdr: sig.signedTxXdr }
    );
  },
};
