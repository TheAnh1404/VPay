import { randomUUID } from "node:crypto";
import {
  amount,
  digest,
  insist,
  integer,
  now,
  secret,
  string,
} from "./common.mjs";
import { admin, privileged } from "./accounts.mjs";
import { alert, all, atomic, log, one, run } from "./db.mjs";

export const final = (phase) =>
  ["Released", "Refunded", "Split", "Cancelled"].includes(phase);
const casePhases = ["Disputed", "ReturnRequired", "ReturnInspect", "ReturnDisputed"];
export function deal(id) {
  const d = one(
    "SELECT d.*,t.body,t.hash FROM deals d JOIN terms t ON t.deal=d.id AND t.version=d.version WHERE d.id=?",
    id,
  );
  insist(d, 404, "Không tìm thấy giao dịch");
  const { body, invite, ...safe } = d;
  return { ...safe, terms: JSON.parse(body) };
}
export function access(user, d) {
  insist(
    user.address === d.seller ||
      user.address === d.buyer ||
      (!user.disabled && admin(user.address)) ||
      (user.resolver && !user.disabled && user.address === d.assigned),
    403,
    "Không có quyền xem hồ sơ",
  );
}
function seller(user, d) {
  insist(d.seller === user.address, 403, "Cần người bán");
}
export function currentPolicy() {
  const row = one("SELECT * FROM policy ORDER BY version DESC LIMIT 1");
  return { version: row.version, ...JSON.parse(row.body) };
}
export function policyUpdate(user, b) {
  privileged(user, true);
  const { version, ...p } = currentPolicy();
  for (const key of Object.keys(p))
    p[key] = integer(b[key] ?? p[key], key === "reserve" ? 60 : 1, 2592000);
  run("INSERT INTO policy VALUES(?,?)", version + 1, JSON.stringify(p));
  log(null, user.address, "PolicyChanged", { version: version + 1 }, "staff");
  return currentPolicy();
}
function terms(b, p) {
  return {
    title: string(b.title, 160),
    description: string(b.description),
    quantity: integer(b.quantity, 1, 100000),
    condition: string(b.condition, 1000),
    commitments: string(b.commitments),
    returnTerms: string(b.returnTerms),
    amount: amount(b.amount),
    asset: "XLM",
    network: "TESTNET",
    fee: "0",
    inspection: integer(b.inspection ?? p.inspection, 1, 2592000),
    ship_window: integer(b.ship_window ?? p.ship_window, 1, 2592000),
    return_window: p.return_window,
    reserve: p.reserve,
    review: p.review,
    invite: p.invite,
    policy: p.version,
  };
}
function storeTerms(id, version, t) {
  const body = JSON.stringify(t);
  run(
    "INSERT INTO terms VALUES(?,?,?,?)",
    id,
    version,
    digest(JSON.stringify([id, version, t])),
    body,
  );
}
export function create(user, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const key = string(b.requestId, 100, 8),
    hash = digest(JSON.stringify(b));
  return atomic(() => {
    const previous = one(
      "SELECT * FROM replay WHERE actor=? AND key=?",
      user.address,
      key,
    );
    if (previous) {
      insist(
        previous.body_hash === hash,
        409,
        "Mã yêu cầu đã dùng cho nội dung khác",
      );
      return JSON.parse(previous.result);
    }
    const t = terms(b, currentPolicy()),
      id = secret(),
      invitation = secret();
    run(
      "INSERT INTO deals(id,seller,invite,invite_until,created) VALUES(?,?,?,?,?)",
      id,
      user.address,
      digest(invitation),
      now() + t.invite,
      now(),
    );
    storeTerms(id, 1, t);
    log(id, user.address, "Created", { version: 1 });
    const result = { id, invitation, version: 1 };
    run(
      "INSERT INTO replay VALUES(?,?,?,?)",
      user.address,
      key,
      hash,
      JSON.stringify(result),
    );
    return result;
  });
}
function invitation(token) {
  const row = one(
    "SELECT id FROM deals WHERE invite=? AND invite_until>? AND phase IN ('AwaitingBuyer','Reserved')",
    digest(string(token, 128)),
    now(),
  );
  insist(row, 404, "Lời mời đã dùng, hết hạn hoặc không hợp lệ");
  return deal(row.id);
}
export function preview(token) {
  const d = invitation(token);
  return {
    id: d.id,
    sellerName: one("SELECT name FROM users WHERE address=?", d.seller).name,
    title: d.terms.title,
    ship_window: d.terms.ship_window,
    return_window: d.terms.return_window,
    quantity: d.terms.quantity,
    amount: d.terms.amount,
    asset: d.terms.asset,
    network: "TESTNET",
    inspection: d.terms.inspection,
    fee: d.terms.fee,
    commitments: d.terms.commitments,
    returnTerms: d.terms.returnTerms,
    version: d.version,
    hash: d.hash,
  };
}
export function offeredTerms(user, token) {
  const d = invitation(token);
  insist(
    !user.disabled &&
      (!d.buyer ||
        d.buyer === user.address ||
        d.seller === user.address ||
        d.reserved_until <= now()),
    409,
    "Đã có người giữ chỗ",
  );
  return { ...preview(token), ...d.terms, ownOffer: d.seller === user.address };
}
export function accept(user, token, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  return atomic(() => {
    const d = invitation(token);
    insist(
      user.address !== d.seller,
      403,
      "Người bán không thể tham gia mua cùng giao dịch",
    );
    insist(
      b.version === d.version && b.hash === d.hash,
      409,
      "Điều khoản đã thay đổi",
    );
    // Reserved means no funding authorization has ever been returned for this reservation.
    const expired = d.reserved_until <= now();
    insist(
      !d.buyer || expired || d.buyer === user.address,
      409,
      "Đã có người giữ chỗ",
    );
    if (d.buyer !== user.address || expired) {
      run(
        "UPDATE deals SET buyer=?,reserved_until=?,phase='Reserved' WHERE id=?",
        user.address,
        now() + d.terms.reserve,
        d.id,
      );
      run(
        "INSERT INTO acceptances(deal,version,buyer,accepted) VALUES(?,?,?,?)",
        d.id,
        d.version,
        user.address,
        now(),
      );
      log(d.id, user.address, "Accepted", { version: d.version, hash: d.hash });
    }
    return deal(d.id);
  });
}
export function edit(user, id, action, b) {
  return atomic(() => {
    const d = deal(id);
    insist(
      ["AwaitingBuyer", "Reserved"].includes(d.phase),
      409,
      "Điều khoản hoặc thanh toán đã khóa",
    );
    if (action === "leave") {
      insist(d.buyer === user.address, 403, "Cần người mua");
      run(
        "UPDATE deals SET buyer=NULL,reserved_until=NULL,phase='AwaitingBuyer' WHERE id=?",
        id,
      );
    } else {
      seller(user, d);
      if (action === "cancel")
        run("UPDATE deals SET invite=NULL,phase='Cancelled' WHERE id=?", id);
      else if (action === "invite") {
        const token = secret();
        run(
          "UPDATE deals SET invite=?,invite_until=?,buyer=NULL,reserved_until=NULL,phase='AwaitingBuyer' WHERE id=?",
          digest(token),
          now() + d.terms.invite,
          id,
        );
        log(id, user.address, "InviteRotated");
        return { invitation: token };
      } else {
        insist(b.version === d.version, 409, "Phiên bản cũ");
        const t = terms(b, currentPolicy());
        storeTerms(id, d.version + 1, t);
        run(
          "UPDATE deals SET version=version+1,buyer=NULL,reserved_until=NULL,phase='AwaitingBuyer' WHERE id=?",
          id,
        );
      }
    }
    log(id, user.address, action, { version: d.version });
    return { id, phase: deal(id).phase };
  });
}
export function list(user, role, phase, query = new URLSearchParams()) {
  const where =
    role === "buying"
      ? "buyer=?"
      : role === "selling"
        ? "seller=?"
        : "(buyer=? OR seller=?)";
  const args =
    role === "buying" || role === "selling"
      ? [user.address]
      : [user.address, user.address];
  const since = integer(
    Number(query.get("from") ?? 0),
    0,
    Number.MAX_SAFE_INTEGER,
  );
  const until = integer(
    Number(query.get("to") ?? Number.MAX_SAFE_INTEGER),
    since,
    Number.MAX_SAFE_INTEGER,
  );
  const limit = integer(Number(query.get("limit") ?? 100), 1, 200);
  const offset = integer(
    Number(query.get("offset") ?? 0),
    0,
    Number.MAX_SAFE_INTEGER,
  );
  const id = query.get("id") || "";
  const casesOnly = query.get("cases") === "1";
  // Keep settled cases discoverable, including revisions recovered after a missed poll.
  const caseFilter = casesOnly ? ` AND (
    phase IN (?,?,?,?) OR EXISTS (
      SELECT 1 FROM chain_receipts r WHERE r.deal=deals.id AND r.phase IN (?,?,?,?)
    ) OR EXISTS (
      SELECT 1 FROM events e WHERE e.deal=deals.id AND e.kind='EscrowConfirmed'
      AND json_extract(e.body,'$.phase') IN (?,?,?,?)
    ))` : "";
  return all(
    "SELECT id FROM deals WHERE " +
      where +
      caseFilter +
      " AND (?='' OR phase=?) AND created BETWEEN ? AND ? AND (?='' OR id=?) ORDER BY created DESC,id LIMIT ? OFFSET ?",
    ...args,
    ...(casesOnly ? [...casePhases, ...casePhases, ...casePhases] : []),
    phase,
    phase,
    since,
    until,
    id,
    id,
    limit,
    offset,
  ).map((row) => deal(row.id));
}
export function financial(d) {
  const funded = d.revision > 0,
    settled = ["Released", "Refunded", "Split"].includes(d.phase);
  const total = BigInt(d.terms.amount),
    share = BigInt(d.buyer_share);
  return {
    asset: "XLM",
    network: "TESTNET",
    payment: funded
      ? "Funded"
      : d.phase === "Processing"
        ? "Processing"
        : "Unpaid",
    lockedStroops: funded && !settled ? total.toString() : "0",
    expectedSellerStroops:
      funded && !settled ? (total - share).toString() : "0",
    paidBuyerStroops: settled ? share.toString() : "0",
    paidSellerStroops: settled ? (total - share).toString() : "0",
  };
}
export function dashboard(address) {
  const rows = all(
    "SELECT d.seller,d.phase,d.revision,d.buyer_share,t.body FROM deals d JOIN terms t ON t.deal=d.id AND t.version=d.version WHERE d.seller=? OR d.buyer=?",
    address,
    address,
  );
  let active = 0,
    disputes = 0,
    buying = 0,
    locked = 0n,
    expected = 0n;
  for (const row of rows) {
    const f = financial({ ...row, terms: JSON.parse(row.body) });
    if (!final(row.phase)) active++;
    if (casePhases.includes(row.phase)) disputes++;
    if (row.seller === address) expected += BigInt(f.expectedSellerStroops);
    else {
      buying++;
      locked += BigInt(f.lockedStroops);
    }
  }
  return {
    active,
    disputes,
    buying,
    selling: rows.length - buying,
    buyerLockedStroops: String(locked),
    sellerExpectedStroops: String(expected),
  };
}
export function details(user, id) {
  const d = deal(id);
  access(user, d);
  const staff = !user.disabled && (admin(user.address) || (user.resolver && d.assigned === user.address));
  const receipts = all(
    "SELECT hash,action,status,created FROM intents WHERE deal=? ORDER BY created",
    id,
  );
  return {
    ...d,
    financial: financial(d),
    receipts,
    ledgerReceipts: all(
      "SELECT revision,phase,hash,ledger,at FROM chain_receipts WHERE deal=? ORDER BY revision",
      id,
    ),
    history: all(
      "SELECT * FROM events WHERE deal=? AND (scope='parties' OR ?=1) ORDER BY id",
      id,
      Number(staff),
    ),
    termsHistory: all(
      "SELECT version,hash,body FROM terms WHERE deal=? ORDER BY version",
      id,
    ),
    acceptances: all(
      "SELECT version,buyer,accepted FROM acceptances WHERE deal=? ORDER BY id",
      id,
    ),
    shipments: all(
      "SELECT leg,tracking,status,last_at,'simulated' AS provider FROM shipments WHERE deal=?",
      id,
    ),
    evidence: all(
      "SELECT id,actor,name,type,hash,at FROM evidence WHERE deal=?",
      id,
    ),
  };
}
export function file(user, id, b) {
  const d = deal(id);
  access(user, d);
  insist(
    (d.seller === user.address ||
      (d.buyer === user.address && d.revision > 0)) &&
      !final(d.phase),
    403,
    "Chỉ các bên được nộp chứng cứ",
  );
  const bytes = Buffer.from(string(b.base64, 7000000), "base64"),
    name = string(b.name, 120);
  const formats = {
    "image/png": "89504e470d0a1a0a",
    "image/jpeg": "ffd8ff",
    "application/pdf": "255044462d",
    "video/webm": "1a45dfa3",
  };
  insist(
    Object.hasOwn(formats, b.type) &&
      bytes.length <= 5 * 1024 * 1024 &&
      bytes.toString("hex", 0, 8).startsWith(formats[b.type]),
    415,
    "Định dạng tệp không được hỗ trợ",
  );
  const eid = randomUUID(),
    hash = digest(bytes);
  return atomic(() => {
    insist(
      one(
        "SELECT count(*) AS n FROM evidence WHERE deal=? AND actor=?",
        id,
        user.address,
      ).n < 32,
      429,
      "Đã đạt giới hạn tệp",
    );
    run(
      "INSERT INTO evidence VALUES(?,?,?,?,?,?,?,?)",
      eid,
      id,
      user.address,
      name,
      b.type,
      hash,
      bytes,
      now(),
    );
    log(id, user.address, "EvidenceAdded", { id: eid, hash });
    return { id: eid, hash };
  });
}
export function readFile(user, id, eid) {
  access(user, deal(id));
  const f = one("SELECT * FROM evidence WHERE id=? AND deal=?", eid, id);
  insist(f, 404, "Không tìm thấy tệp");
  insist(digest(f.data) === f.hash, 500, "Tệp sai mã kiểm tra");
  return new Response(f.data, {
    headers: {
      "Content-Type": f.type,
      "Content-Disposition":
        "attachment; filename*=UTF-8''" + encodeURIComponent(f.name),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export function note(user, id, b) {
  const d = deal(id);
  access(user, d);
  const kind = string(b.kind, 40),
    content = string(b.content);
  insist(
    ["Disputed", "ReturnDisputed", "ReturnRequired", "ReturnInspect"].includes(
      d.phase,
    ),
    409,
    "Chưa có hồ sơ đang xử lý",
  );
  if (
    [
      "InternalNote",
      "EvidenceRequest",
      "DraftDecision",
      "AcceptAssignment",
      "DeclineAssignment",
    ].includes(kind)
  ) {
    privileged(user, false);
    insist(d.assigned === user.address, 403, "Hồ sơ chưa được phân công");
  } else
    insist(
      kind === "Response" && [d.seller, d.buyer].includes(user.address),
      403,
      "Thiếu quyền phản hồi",
    );
  if (kind === "EvidenceRequest")
    insist(
      ["buyer", "seller"].includes(b.target),
      400,
      "Cần chọn bên cung cấp bằng chứng",
    );
  if (kind === "DeclineAssignment") alert(d, "ResolverReassignmentRequired");
  const due =
    kind === "EvidenceRequest"
      ? integer(b.due, now() + 1, now() + 2592000)
      : null;
  log(
    id,
    user.address,
    kind,
    {
      content,
      due,
      target: kind === "EvidenceRequest" ? b.target : null,
      revision: d.revision,
    },
    ["InternalNote", "DraftDecision", "DeclineAssignment"].includes(kind)
      ? "staff"
      : "parties",
  );
  return { ok: true };
}
