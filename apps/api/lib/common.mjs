import {
  createHash,
  randomBytes,
  timingSafeEqual,
  createPublicKey,
  verify,
} from "node:crypto";

export const DEFAULT_TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
export const DEFAULT_TESTNET_USDC_ISSUER =
  "GBPRBYNTXJYTWVOP2WB62FZWHCUTCIB5SNX6KLJPIOOEH4QURLIFN3XK";
export const DEFAULT_CIRCLE_TESTNET_USDC_ISSUER = DEFAULT_TESTNET_USDC_ISSUER;
export const networkPassphrase = () =>
  process.env.STELLAR_NETWORK_PASSPHRASE?.trim() || DEFAULT_TESTNET_PASSPHRASE;
export const networkName = () =>
  networkPassphrase().includes("Public Global") ? "PUBLIC" : "TESTNET";
export const network = DEFAULT_TESTNET_PASSPHRASE;
export const now = () => Math.floor(Date.now() / 1000);
export const secret = () => randomBytes(32).toString("hex");
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export class ApiError extends Error {
  constructor(status, message, errorCode = null, details = null) {
    super(message);
    this.status = status;
    this.errorCode = errorCode;
    this.details = details;
  }
}
export function insist(ok, status, message, errorCode = null, details = null) {
  if (!ok) throw new ApiError(status, message, errorCode, details);
}
export function string(v, max = 4000, min = 1) {
  insist(
    typeof v === "string" && v.trim().length >= min && v.length <= max,
    400,
    "Văn bản không hợp lệ",
  );
  return v.trim();
}
export function integer(v, min, max) {
  insist(
    Number.isSafeInteger(v) && v >= min && v <= max,
    400,
    "Số nguyên ngoài phạm vi",
  );
  return v;
}
export function amount(v, min = 1n) {
  insist(
    typeof v === "string" &&
      /^(0|[1-9][0-9]{0,18})$/.test(v) &&
      BigInt(v) >= min &&
      BigInt(v) <= 9223372036854775807n,
    400,
    "Số stroop không hợp lệ",
  );
  return v;
}
export function equal(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)))
  );
}

// A classic Ed25519 StrKey is version + 32 public-key bytes + little-endian CRC16-XModem.
export function publicKey(address) {
  insist(
    typeof address === "string" && /^G[A-Z2-7]{55}$/.test(address),
    400,
    "Địa chỉ ví không hợp lệ",
  );
  let bits = 0,
    value = 0;
  const bytes = [];
  for (const ch of address) {
    value = (value << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 255);
    }
  }
  const data = Buffer.from(bytes);
  let crc = 0;
  for (const byte of data.subarray(0, 33)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++)
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 65535;
  }
  insist(
    data[0] === 48 && data.readUInt16LE(33) === crc,
    400,
    "Địa chỉ ví sai checksum",
  );
  return createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      data.subarray(1, 33),
    ]),
    type: "spki",
    format: "der",
  });
}
export function verifyMessage(address, message, signature) {
  const hashed = Buffer.from(
    digest("Stellar Signed Message:\n" + message),
    "hex",
  );
  return verify(
    null,
    hashed,
    publicKey(address),
    Buffer.from(string(signature, 100), "base64"),
  );
}
export async function jsonBody(req, limit = 65536) {
  insist(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
    "Cần application/json",
  );
  const chunks = [];
  let size = 0;
  const reader = req.body?.getReader();
  insist(reader, 400, "Thiếu dữ liệu");
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new ApiError(413, "Quá dung lượng cho phép");
    }
    chunks.push(value);
  }
  let obj;
  try {
    obj = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new ApiError(400, "JSON không hợp lệ");
  }
  insist(
    obj && typeof obj === "object" && !Array.isArray(obj),
    400,
    "Cần JSON object",
  );
  return obj;
}
