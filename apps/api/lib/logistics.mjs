import { createHmac } from "node:crypto";
import {
  digest,
  equal,
  insist,
  integer,
  now,
  secret,
  string,
} from "./common.mjs";
import { access, deal, final } from "./deals.mjs";
import { alert, all, atomic, jsonText, log, one, run } from "./db.mjs";

export const logisticsMode = () => (carrierRelay() ? "relay" : "simulated");

function carrierRelay() {
  const token = process.env.VPAY_CARRIER_RELAY_TOKEN?.trim();
  const webhookSecret = process.env.VPAY_CARRIER_WEBHOOK_SECRET?.trim();
  if (!token || token.length < 32 || !webhookSecret || webhookSecret.length < 32) return null;
  try {
    const url = new URL(process.env.VPAY_CARRIER_RELAY_URL?.trim());
    return url.protocol === "https:" && !url.username && !url.password ? { url, token } : null;
  } catch {
    return null;
  }
}

export async function label(user, id, b) {
  insist(!user.disabled, 403, "Tài khoản bị hạn chế");
  const leg = string(b.leg, 10),
    tracking = string(b.tracking, 80).toUpperCase();
  insist(/^[A-Z0-9-]{5,80}$/.test(tracking), 400, "Mã vận đơn không hợp lệ");
  const forward = leg === "outbound";
  insist(forward || leg === "return", 400, "Chiều giao hàng không hợp lệ");
  return atomic(async () => {
    const d = await deal(id);
    access(user, d);
    insist(user.address === (forward ? d.seller : d.buyer), 403, "Cần người gửi kiện");
    insist(d.phase === (forward ? "Funded" : "ReturnRequired"), 409, "Chưa thể khai báo vận đơn");
    const old = await one(
      "SELECT * FROM shipments WHERE deal=? AND leg=?",
      id,
      leg,
    );
    if (old?.tracking === tracking) return {
      leg, tracking, binding: old.binding, status: old.status, provider: old.provider,
    };
    insist(
      !old && !(await one("SELECT deal FROM shipments WHERE tracking=?", tracking)),
      409,
      "Mã vận đơn đã liên kết",
    );
    if (forward)
      insist(!(await one(
        "SELECT 1 FROM carrier_booking_requests WHERE deal=? AND state IN ('PENDING','BOOKED','NEEDS_REVIEW')", id,
      )), 409, "Đang chờ kết quả tạo vận đơn từ đối tác");
    const provider = logisticsMode();
    insist(provider !== "relay" || carrierRelay(), 503, "Kết nối hãng vận chuyển chưa được cấu hình đủ");
    const binding = secret();
    await run(
      "INSERT INTO shipments(deal,leg,tracking,binding,status,provider) VALUES(?,?,?,?,?,?)",
      id,
      leg,
      tracking,
      binding,
      "Declared",
      provider,
    );
    await log(id, user.address, "LabelDeclared", {
      leg,
      tracking,
      provider,
    });
    return { leg, tracking, binding, provider };
  });
}

export async function registerCarrierShipments() {
  const settings = carrierRelay();
  if (!settings) return;
  const time = now();
  const jobs = await all(
    `SELECT s.deal,s.leg,s.tracking,s.binding,d.seller,d.buyer FROM shipments s
     JOIN deals d ON d.id=s.deal WHERE s.provider='relay'
       AND s.carrier_registered_at IS NULL AND s.carrier_next_attempt<=?
       AND ((s.leg='outbound' AND d.phase IN ('Funded','CancelPending','Shipped'))
         OR (s.leg='return' AND d.phase='ReturnRequired'))
     ORDER BY s.carrier_next_attempt,s.deal LIMIT 5`,
    time,
  );
  await Promise.all(jobs.map(async (job) => {
    const claimed = await one(
      `UPDATE shipments SET carrier_next_attempt=?,carrier_attempts=carrier_attempts+1
       WHERE deal=? AND leg=? AND carrier_registered_at IS NULL AND carrier_next_attempt<=?
       RETURNING carrier_attempts`,
      time + 60, job.deal, job.leg, time,
    );
    if (!claimed) return;
    const forward = job.leg === "outbound";
    try {
      const response = await fetch(settings.url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: {
          "Authorization": `Bearer ${settings.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": job.binding,
        },
        body: JSON.stringify({
          deal: job.deal, leg: job.leg, tracking: job.tracking, binding: job.binding,
          sender: forward ? job.seller : job.buyer,
          recipient: forward ? job.buyer : job.seller,
        }),
      });
      if (!response.ok) throw new Error("Carrier relay rejected the request");
      await run("UPDATE shipments SET carrier_registered_at=? WHERE deal=? AND leg=?", now(), job.deal, job.leg);
    } catch {
      await run("UPDATE shipments SET carrier_next_attempt=? WHERE deal=? AND leg=?",
        now() + Math.min(900, 30 * 2 ** Math.min(claimed.carrier_attempts, 5)), job.deal, job.leg);
      if (claimed.carrier_attempts >= 3) await alert(await deal(job.deal), "CarrierRegistrationRequired");
    }
  }));
}

export async function carrier(b, headers, provider = "simulated") {
  const key = provider === "relay" ? process.env.VPAY_CARRIER_WEBHOOK_SECRET?.trim() : process.env.VPAY_LOGISTICS_SECRET;
  insist(key?.length >= 32, 503, "Chưa cấu hình webhook vận chuyển");
  const timestamp = headers.get("x-vpay-time"),
    signature = headers.get("x-vpay-signature");
  insist(
    timestamp &&
      /^\d+$/.test(timestamp) &&
      Math.abs(now() - Number(timestamp)) <= 300,
    401,
    "Webhook hết hiệu lực",
  );
  // Canonical array is shared with the adapter. No object key-order dependency.
  const fields = [
    "eventId",
    "deal",
    "leg",
    "tracking",
    "binding",
    "sender",
    "recipient",
    "kind",
    "at",
  ];
  const canonical = JSON.stringify(fields.map((k) => b[k] ?? null));
  const hash = digest(canonical);
  insist(
    equal(
      createHmac("sha256", key)
        .update(timestamp + "." + canonical)
        .digest("hex"),
      signature,
    ),
    401,
    "Chữ ký hãng không hợp lệ",
  );
  const repeated = await one(
    "SELECT body_hash,state,provider FROM carrier_events WHERE id=?",
    string(b.eventId, 100),
  );
  if (repeated) {
    insist(repeated.body_hash === hash && repeated.provider === provider, 409, "Trùng mã sự kiện khác nội dung");
    return { status: repeated.state };
  }
  const eventId = string(b.eventId, 100),
    at = integer(b.at, 1, now()),
    d = await deal(string(b.deal, 64)),
    leg = string(b.leg, 10);
  insist(["outbound", "return"].includes(leg), 400, "Sai chiều vận chuyển");
  const kind = string(b.kind, 30);
  insist(
    [
      "Accepted",
      "InTransit",
      "Delivered",
      "Failed",
      "Lost",
      "NoHandover",
      "Conflict",
    ].includes(kind),
    400,
    "Sự kiện hãng không hợp lệ",
  );
  if (kind === "NoHandover")
    insist(
      d.phase === "CancelPending" && leg === "outbound",
      409,
      "Chưa có yêu cầu hủy cần xác minh",
    );
  const sender = leg === "outbound" ? d.seller : d.buyer,
    recipient = leg === "outbound" ? d.buyer : d.seller;
  const shipment = await one(
    "SELECT * FROM shipments WHERE deal=? AND leg=?",
    d.id,
    leg,
  );
  insist(provider === (shipment?.provider ?? logisticsMode()), 409, "Sai nguồn dữ liệu giao nhận");
  insist(
    d.revision > 0 &&
      at >= d.created &&
      b.sender === sender &&
      b.recipient === recipient &&
      (shipment
        ? b.tracking === shipment.tracking && b.binding === shipment.binding
        : kind === "NoHandover" &&
          d.phase === "CancelPending" &&
          leg === "outbound" &&
          b.tracking === null &&
          b.binding === null),
    409,
    "Thông tin kiện không khớp giao dịch",
  );
  return atomic(async () => {
    const prev = await one("SELECT * FROM carrier_events WHERE id=?", eventId);
    if (prev) {
      insist(prev.body_hash === hash && prev.provider === provider, 409, "Trùng mã sự kiện khác nội dung");
      return { status: prev.state };
    }
    await run(
      "INSERT INTO carrier_events(id,deal,leg,kind,at,body_hash,provider) VALUES(?,?,?,?,?,?,?)",
      eventId,
      d.id,
      leg,
      kind,
      at,
      hash,
      provider,
    );
    await run("UPDATE deals SET next_check=0 WHERE id=?", d.id);
    await log(d.id, "carrier", "CarrierEvent", {
      leg,
      kind,
      at,
      provider,
    });
    return { status: "Queued" };
  });
}
export async function nextCarrier(d) {
  const events = await all(
    "SELECT * FROM carrier_events WHERE deal=? AND state='Queued' ORDER BY at,id",
    d.id,
  );
  for (const event of events) {
    const ship = await one(
      "SELECT * FROM shipments WHERE deal=? AND leg=?",
      d.id,
      event.leg,
    );
    const forward = event.leg === "outbound";
    const mark = (status) =>
      run("UPDATE carrier_events SET state=? WHERE id=?", status, event.id);
    if (final(d.phase)) {
      await mark("Superseded");
      continue;
    }
    const legPast = forward
      ? !["Funded", "CancelPending", "Shipped"].includes(d.phase)
      : d.phase !== "ReturnRequired";
    const track = () =>
      run(
        "UPDATE shipments SET status=?,last_at=? WHERE deal=? AND leg=? AND last_at<=?",
        event.kind,
        event.at,
        d.id,
        event.leg,
        event.at,
      );
    if (["Conflict", "Lost", "Failed"].includes(event.kind)) {
      if (event.at >= (ship?.last_at ?? 0)) {
        await track();
        await alert(d, "Carrier" + event.kind);
        if (
          event.kind !== "Failed" &&
          !["Disputed", "ReturnDisputed"].includes(d.phase) &&
          !(
            ["Inspecting", "ReturnInspect"].includes(d.phase) &&
            now() >= d.deadline
          )
        )
          return {
            action: "incident",
            data: { event: event.id, digest: event.body_hash },
          };
      }
      await mark("Reviewed");
      continue;
    }
    if (event.kind === "NoHandover") {
      if (d.phase !== "CancelPending" || !forward) {
        await mark("Superseded");
        continue;
      }
      if (
        await one(
          "SELECT id FROM carrier_events WHERE deal=? AND leg='outbound' AND kind IN ('Accepted','InTransit','Delivered','Lost','Conflict','Failed')",
          d.id,
        )
      ) {
        await alert(d, "ConflictingHandover");
        await mark("Exception");
        continue;
      }
      return { action: "cancel", data: { event: event.id, at: event.at } };
    }
    if (event.kind === "Accepted") {
      if (legPast) {
        await mark("Superseded");
        continue;
      }
      if (forward && ["CancelPending", "Funded"].includes(d.phase))
        return { action: "shipped", data: { at: event.at, event: event.id } };
      if (!forward && d.phase === "ReturnRequired") {
        if (ship?.status === "Delivered") {
          await mark("Superseded");
        } else {
          await track();
          await mark("Verified");
        }
        continue;
      }
      if (forward && d.phase === "Shipped" && d.revision >= 2) {
        if (ship?.status === "Delivered") {
          await mark("Superseded");
        } else {
          await track();
          await mark("Verified");
        }
        continue;
      }
      await mark("Superseded");
      continue;
    }
    if (event.kind === "InTransit") {
      if (legPast || !ship || ship.status === "Delivered") {
        await mark("Superseded");
        continue;
      }
      if (["Accepted", "InTransit"].includes(ship.status)) {
        await track();
        await mark("Verified");
        continue;
      }
      continue;
    }
    if (event.kind === "Delivered") {
      if (legPast || !ship) {
        await mark("Superseded");
        continue;
      }
      if (!["Accepted", "InTransit"].includes(ship.status)) {
        if (ship.status === "Delivered") await mark("Superseded");
        continue;
      }
      if (event.at < ship.last_at || event.at < d.chain_since) {
        await mark("Exception");
        await alert(d, "CarrierTimestampConflict");
        continue;
      }
      if (d.phase === (forward ? "Shipped" : "ReturnRequired")) {
        const inspection = Number(d.terms?.inspection ?? 0);
        if (
          (inspection > 0 && event.at + inspection <= now()) ||
          (!forward && d.deadline && event.at > d.deadline)
        ) {
          await track();
          await mark("Exception");
          await log(d.id, "carrier", "CarrierDeliveryWindowExpired", {
            leg: event.leg,
            event: event.id,
            at: event.at,
            inspection,
          });
          return {
            action: "incident",
            data: {
              digest: digest(
                d.id + "/" + d.revision + "/late-delivery/" + event.id,
              ),
            },
          };
        }
        return { action: "delivered", data: { at: event.at, event: event.id } };
      }
    }
  }
}
export async function finishCarrier(id) {
  const rows = await all(
    `SELECT i.status,i.payload,e.id,e.kind,e.leg,e.at FROM intents i JOIN carrier_events e ON e.id=${jsonText("i.payload", "event")} WHERE i.deal=? AND e.state='Queued' AND i.status IN ('Confirmed','Failed')`,
    id,
  );
  for (const row of rows) {
    const success = row.status === "Confirmed";
    await run(
      "UPDATE carrier_events SET state=? WHERE id=?",
      success ? "Verified" : "Exception",
      row.id,
    );
    if (success)
      await run(
        "UPDATE shipments SET status=?,last_at=? WHERE deal=? AND leg=? AND last_at<=?",
        row.kind,
        row.at,
        id,
        row.leg,
        row.at,
      );
    else await alert(await deal(id), "CarrierConfirmationFailed");
  }
}
