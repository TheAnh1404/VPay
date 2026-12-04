import { randomUUID } from "node:crypto";
import { amount, insist, now, string } from "./common.mjs";
import { access, deal } from "./deals.mjs";
import { all, atomic, log, one, run } from "./db.mjs";

const enabled = () => process.env.VPAY_MUTUAL_SETTLEMENT === "1";

async function caseForParty(user, id) {
  const order = await deal(id);
  access(user, order);
  insist(!user.disabled && [order.seller, order.buyer].includes(user.address), 403, "Cần một bên đang tham gia giao dịch");
  insist(enabled(), 409, "Chính sách thỏa thuận chưa được bật");
  insist(["Disputed", "ReturnDisputed"].includes(order.phase), 409, "Hồ sơ chưa ở giai đoạn phân xử");
  const commonAccount = await one(
    `SELECT 1 FROM account_wallets s JOIN account_wallets b ON s.account_id=b.account_id
     WHERE s.address=? AND b.address=?`,
    order.seller, order.buyer,
  );
  insist(!commonAccount, 409, "Hai bên cần có quyền xác nhận độc lập");
  return order;
}

export async function settlementProposals(user, id) {
  const order = await deal(id);
  access(user, order);
  const proposals = await all(
    "SELECT * FROM settlement_proposals WHERE deal=? ORDER BY created DESC,id DESC LIMIT 50",
    id,
  );
  return {
    enabled: enabled(),
    proposals: proposals.map((row) => ({
      ...row,
      state: row.state === "PENDING" && row.expires <= now() ? "EXPIRED" : row.state,
    })),
  };
}

export async function proposeSettlement(user, id, body) {
  const buyerShare = amount(body.buyerShare, 0n);
  const rationale = string(body.rationale, 1500);
  insist(typeof body.needsReturn === "boolean", 400, "Cần xác định nghĩa vụ trả hàng");
  const feePayer = body.returnFeePayer ?? null;
  insist(feePayer === null || (body.needsReturn && ["buyer", "seller"].includes(feePayer)),
    400, "Bên chịu phí trả hàng không hợp lệ");
  return atomic(async () => {
    const order = await caseForParty(user, id);
    const principal = BigInt(order.fundedAmountMinor || order.amountMinor || order.terms.amount);
    insist(order.revision === body.revision && BigInt(buyerShare) <= principal, 409, "Phiên bản hồ sơ hoặc số tiền đã thay đổi");
    insist(!body.needsReturn || (order.phase === "Disputed" && BigInt(buyerShare) > 0n),
      409, "Phương án trả hàng cần có khoản hoàn và thuộc tranh chấp ban đầu");
    const time = now();
    await run(
      "UPDATE settlement_proposals SET state='EXPIRED' WHERE deal=? AND revision=? AND state='PENDING' AND expires<=?",
      id, order.revision, time,
    );
    const proposal = randomUUID();
    const result = await run(
      `INSERT INTO settlement_proposals(id,deal,revision,proposer,buyer_share,needs_return,rationale,created,expires,return_fee_payer)
       VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      proposal, id, order.revision, user.address, buyerShare, Number(body.needsReturn),
      rationale, time, time + order.terms.review, feePayer,
    );
    insist(result.changes, 409, "Đã có phương án đang chờ phản hồi hoặc đã được chấp nhận");
    await log(id, user.address, "SettlementProposed", { proposal, revision: order.revision });
    return { id: proposal };
  });
}

export async function respondToProposal(user, id, proposalId, body) {
  const action = body.action;
  insist(["accept", "decline", "withdraw"].includes(action), 400, "Phản hồi thỏa thuận không hợp lệ");
  return atomic(async () => {
    const order = await caseForParty(user, id);
    const proposal = await one("SELECT * FROM settlement_proposals WHERE id=? AND deal=?", proposalId, id);
    insist(proposal && proposal.revision === order.revision && proposal.state === "PENDING" && proposal.expires > now(),
      409, "Phương án không còn chờ phản hồi");
    insist((action === "withdraw") === (proposal.proposer === user.address), 403, "Tài khoản không có quyền phản hồi theo cách này");
    const state = action === "accept" ? "ACCEPTED" : action === "decline" ? "DECLINED" : "WITHDRAWN";
    const result = await run(
      "UPDATE settlement_proposals SET state=?,responded=? WHERE id=? AND state='PENDING' AND expires>?",
      state, now(), proposal.id, now(),
    );
    insist(result.changes, 409, "Phương án đã thay đổi");
    await log(id, user.address, "SettlementProposalResponded", { proposal: proposal.id, state, revision: order.revision });
    return { ok: true };
  });
}

export async function checkAcceptedProposal(order, id, buyerShare, needsReturn, feePayer) {
  insist(enabled(), 409, "Chính sách thỏa thuận chưa được bật");
  const row = await one(
    "SELECT buyer_share,needs_return,return_fee_payer FROM settlement_proposals WHERE id=? AND deal=? AND revision=? AND state='ACCEPTED'",
    string(id, 36), order.id, order.revision,
  );
  insist(row && row.buyer_share === buyerShare && Boolean(row.needs_return) === needsReturn && row.return_fee_payer === feePayer,
    409, "Phân bổ phải khớp phương án đã được hai bên đồng ý ở phiên bản hiện tại");
}
