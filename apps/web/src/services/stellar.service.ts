import type {
  LivePolicy,
  PrepareActionCommand,
  PreparedIntent,
  StellarNetwork,
  StellarWalletState,
  SubmitTxResult,
  TrustlinePrepareResult,
  TrustlineSubmitResult,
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
const DEFAULT_VARIAL_SDK_URL =
  "https://unpkg.com/@stellar/varial-sdk@7.0.0/build/index.min.js";

let loading: Promise<Varial> | undefined;
let cachedPolicy: { data: LivePolicy; at: number } | null = null;

export class ApiFailure extends Error {
  readonly status: number;
  readonly errorCode: string | null;
  readonly payload: Record<string, unknown> | null;

  constructor(
    status: number,
    message: string,
    errorCode: string | null = null,
    payload: Record<string, unknown> | null = null
  ) {
    super(message);
    this.name = "ApiFailure";
    this.status = status;
    this.errorCode = errorCode;
    this.payload = payload;
  }
}

export type WalletErrorCode =
  | "WALLET_NOT_INSTALLED_OR_LOCKED"
  | "WALLET_ACCOUNT_MISMATCH"
  | "WRONG_NETWORK"
  | "USER_REJECTED_SIGN"
  | "SDK_LOAD_FAILED";

export class WalletFailure extends Error {
  readonly errorCode: WalletErrorCode;

  constructor(errorCode: WalletErrorCode, message: string) {
    super(message);
    this.name = "WalletFailure";
    this.errorCode = errorCode;
  }
}

function isUserRejection(msg?: string): boolean {
  return Boolean(msg && /reject|cancel|declin|denied|aborted/i.test(msg));
}

async function varial(): Promise<Varial> {
  if (typeof window === "undefined") {
    throw new WalletFailure(
      "WALLET_NOT_INSTALLED_OR_LOCKED",
      "Chỉ kết nối ví Varial trên trình duyệt."
    );
  }
  if (window.freighterApi) return window.freighterApi;
  if (!loading) {
    const sdkUrl =
      process.env.NEXT_PUBLIC_VARIAL_SDK_URL?.trim() || DEFAULT_VARIAL_SDK_URL;
    const sdkIntegrity = process.env.NEXT_PUBLIC_VARIAL_SDK_INTEGRITY?.trim();
    loading = new Promise<Varial>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = sdkUrl;
      s.async = true;
      if (sdkIntegrity) {
        s.integrity = sdkIntegrity;
      }
      s.crossOrigin = "anonymous";
      s.referrerPolicy = "no-referrer";
      const timeout = window.setTimeout(() => {
        reject(
          new WalletFailure(
            "SDK_LOAD_FAILED",
            "Hết thời gian tải SDK Varial. Kiểm tra kết nối mạng hoặc extension ví."
          )
        );
      }, 12000);

      s.onload = () => {
        window.clearTimeout(timeout);
        if (
          window.freighterApi &&
          typeof window.freighterApi.signTransaction === "function"
        ) {
          resolve(window.freighterApi);
        } else {
          reject(
            new WalletFailure(
              "SDK_LOAD_FAILED",
              "SDK Varial chưa sẵn sàng trong trình duyệt."
            )
          );
        }
      };
      s.onerror = () => {
        window.clearTimeout(timeout);
        reject(
          new WalletFailure(
            "SDK_LOAD_FAILED",
            "Không tải được SDK Varial. Hãy cài đặt extension Varial (Freighter)."
          )
        );
      };
      document.head.appendChild(s);
    }).catch((err) => {
      loading = undefined;
      throw err;
    });
  }
  return loading;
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
    const payload =
      data && typeof data === "object"
        ? (data as Record<string, unknown>)
        : null;
    const errorCode =
      typeof payload?.errorCode === "string"
        ? payload.errorCode
        : typeof payload?.code === "string"
          ? payload.code
          : null;
    throw new ApiFailure(
      res.status,
      typeof payload?.error === "string" ? payload.error : "Yêu cầu thất bại",
      errorCode,
      payload
    );
  }
  return data;
}

async function getRuntimePolicy(forceRefresh = false): Promise<LivePolicy | null> {
  if (
    !forceRefresh &&
    cachedPolicy &&
    Date.now() - cachedPolicy.at < 30_000
  ) {
    return cachedPolicy.data;
  }
  try {
    const p = await api<LivePolicy>("policy");
    cachedPolicy = { data: p, at: Date.now() };
    return p;
  } catch {
    return cachedPolicy?.data ?? null;
  }
}

async function resolvePassphrase(): Promise<{
  passphrase: string;
  networkLabel: string;
}> {
  const p = await getRuntimePolicy();
  const passphrase = p?.networkPassphrase || STELLAR_TESTNET_PASSPHRASE;
  const networkLabel =
    p?.network === "PUBLIC" ? "Stellar Mainnet (Public)" : "Stellar Testnet";
  return { passphrase, networkLabel };
}

async function checkNetwork(wallet: Varial): Promise<string> {
  const { passphrase, networkLabel } = await resolvePassphrase();
  const net = await wallet.getNetworkDetails();
  if (net.error || net.networkPassphrase !== passphrase) {
    throw new WalletFailure(
      "WRONG_NETWORK",
      `Ví Varial đang ở sai mạng. Hãy chuyển Varial sang ${networkLabel}.`
    );
  }
  return passphrase;
}

async function ensureActiveWalletAddress(
  wallet: Varial,
  expectedAddress: string
): Promise<void> {
  const conn = await wallet.isConnected();
  if (!conn.isConnected) {
    throw new WalletFailure(
      "WALLET_NOT_INSTALLED_OR_LOCKED",
      "Cần cài đặt hoặc mở khóa ví Varial (Freighter)."
    );
  }
  const access = await wallet.requestAccess();
  if (access.error || !access.address) {
    throw new WalletFailure(
      isUserRejection(access.error?.message)
        ? "USER_REJECTED_SIGN"
        : "WALLET_NOT_INSTALLED_OR_LOCKED",
      access.error?.message || "Chưa cấp quyền đọc địa chỉ ví Varial."
    );
  }
  if (access.address !== expectedAddress) {
    throw new WalletFailure(
      "WALLET_ACCOUNT_MISMATCH",
      `Hãy chọn ví ${expectedAddress.slice(0, 6)}...${expectedAddress.slice(-4)} của giao dịch trong Varial rồi thử lại.`
    );
  }
}

function state(
  address: string | null,
  provider: StellarWalletState["provider"] = "FREIGHTER"
): StellarWalletState {
  return {
    connected: !!address,
    provider: address ? provider : null,
    address,
    network: cachedPolicy?.data.network ?? "TESTNET",
    xlmBalance: null,
    usdcBalance: null,
  };
}

async function signWithVarial(
  xdr: string,
  address: string,
  cancelFallback = "Bạn đã hủy ký giao dịch trên ví Varial."
): Promise<string> {
  const w = await varial();
  await ensureActiveWalletAddress(w, address);
  const networkPassphrase = await checkNetwork(w);
  const sig = await w.signTransaction(xdr, {
    address,
    networkPassphrase,
  });
  if (sig.error || !sig.signedTxXdr || sig.signerAddress !== address) {
    throw new WalletFailure(
      isUserRejection(sig.error?.message)
        ? "USER_REJECTED_SIGN"
        : "WALLET_ACCOUNT_MISMATCH",
      sig.error?.message || cancelFallback
    );
  }
  return sig.signedTxXdr;
}

export const stellarService = {
  getContractAddress: () =>
    cachedPolicy?.data.activeContractId ||
    process.env.NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID ||
    "",

  getNetwork: (): StellarNetwork => cachedPolicy?.data.network ?? "TESTNET",

  getExplorerTxUrl: (hash: string, net: StellarNetwork = "TESTNET") =>
    "https://stellar.expert/explorer/" +
    (net === "PUBLIC" ? "public" : "testnet") +
    "/tx/" +
    hash,

  getExplorerContractUrl: (
    id =
      cachedPolicy?.data.activeContractId ||
      process.env.NEXT_PUBLIC_SOROBAN_ESCROW_CONTRACT_ID ||
      "",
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
    provider: "FREIGHTER" = "FREIGHTER",
    forEmailAccount = false,
    {
      expectedAddress,
      verifiedWallets = [],
      forcePrompt = false,
    }: {
      expectedAddress?: string;
      verifiedWallets?: readonly string[];
      forcePrompt?: boolean;
    } = {}
  ): Promise<StellarWalletState> {
    const w = await varial();
    if (!(await w.isConnected()).isConnected) {
      throw new WalletFailure(
        "WALLET_NOT_INSTALLED_OR_LOCKED",
        "Cần cài đặt hoặc mở khóa ví Varial (Freighter)."
      );
    }
    if (
      forcePrompt &&
      !expectedAddress &&
      (verifiedWallets.length > 0 || !forEmailAccount) &&
      typeof w.disconnect === "function"
    ) {
      await w.disconnect().catch(() => {});
    }
    const a = await w.requestAccess();
    if (a.error || !a.address) {
      throw new WalletFailure(
        isUserRejection(a.error?.message)
          ? "USER_REJECTED_SIGN"
          : "WALLET_NOT_INSTALLED_OR_LOCKED",
        a.error?.message || "Chưa cấp quyền kết nối ví Varial."
      );
    }
    await checkNetwork(w);
    if (expectedAddress && a.address !== expectedAddress) {
      throw new WalletFailure("WALLET_ACCOUNT_MISMATCH", `Hãy chọn ví ${expectedAddress} trong Varial để tiếp tục giao dịch.`);
    }
    if (!forcePrompt && forEmailAccount && verifiedWallets.includes(a.address)) return state(a.address, provider);
    const authPath = forEmailAccount ? "auth/wallet" : "auth";
    const c = await api<{ id: string; message: string }>(`${authPath}/challenge`, {
      address: a.address,
    });
    const sig = await w.signMessage(c.message, { address: a.address });
    if (sig.error || !sig.signedMessage || sig.signerAddress !== a.address) {
      throw new WalletFailure(
        isUserRejection(sig.error?.message)
          ? "USER_REJECTED_SIGN"
          : "WALLET_ACCOUNT_MISMATCH",
        sig.error?.message || "Chữ ký ví SEP-53 không hợp lệ hoặc bị hủy."
      );
    }
    await api(`${authPath}/verify`, { id: c.id, signature: sig.signedMessage });
    return state(a.address, provider);
  },

  async disconnectWallet(): Promise<StellarWalletState> {
    await api("auth/logout", {});
    if (typeof window !== "undefined" && window.freighterApi?.disconnect) {
      await window.freighterApi.disconnect().catch(() => {});
    }
    return state(null);
  },

  async signTransaction(xdr: string, address: string): Promise<string> {
    return signWithVarial(xdr, address);
  },

  async enableUsdcTrustline(
    address: string,
    assetIssuer?: string
  ): Promise<TrustlineSubmitResult> {
    const w = await varial();
    await ensureActiveWalletAddress(w, address);
    await checkNetwork(w);
    const prep = await api<TrustlinePrepareResult>("wallet/trustline/prepare", {
      walletAddress: address,
      assetCode: "USDC",
      ...(assetIssuer ? { assetIssuer } : {}),
    });
    const signedXdr = await signWithVarial(
      prep.xdr,
      address,
      "Bạn đã hủy ký giao dịch kích hoạt trustline USDC."
    );
    const res = await api<TrustlineSubmitResult>("wallet/trustline/submit", {
      walletAddress: address,
      hash: prep.hash,
      signedXdr,
    });
    if (res.status === "Failed") {
      throw new ApiFailure(
        409,
        "Giao dịch kích hoạt trustline USDC bị mạng Stellar từ chối.",
        "SIMULATION_FAILED",
        res as unknown as Record<string, unknown>
      );
    }
    return res;
  },

  async invoke(
    id: string,
    address: string,
    command: PrepareActionCommand | Record<string, unknown>
  ): Promise<PreparedIntent | SubmitTxResult> {
    const w = await varial();
    await ensureActiveWalletAddress(w, address);
    await checkNetwork(w);
    const intent = await api<PreparedIntent>(
      "transactions/" + encodeURIComponent(id) + "/prepare",
      { ...command, walletAddress: address }
    );
    if (!intent.xdr) return intent;
    const signedXdr = await signWithVarial(intent.xdr, address);
    const submitted = await api<SubmitTxResult>(
      "transactions/" + encodeURIComponent(id) + "/submit",
      { hash: intent.hash, signedXdr, walletAddress: address }
    );
    if (submitted.status === "Failed") {
      throw new ApiFailure(
        409,
        "Giao dịch bị Stellar RPC từ chối khi gửi lên sổ cái.",
        submitted.errorCode || "SIMULATION_FAILED",
        submitted as unknown as Record<string, unknown>
      );
    }
    return submitted;
  },
};
