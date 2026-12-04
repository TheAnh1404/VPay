import { randomUUID } from "node:crypto";
import { ApiError, insist, integer, now, secret, string } from "./common.mjs";
import { access, deal } from "./deals.mjs";
import { alert, all, atomic, log, one, run } from "./db.mjs";

function bookingConfig() {
  const token = process.env.VPAY_CARRIER_RELAY_TOKEN?.trim();
  if (!token || token.length < 32 || (process.env.VPAY_CARRIER_WEBHOOK_SECRET?.trim().length ?? 0) < 32) return null;
  try {
    const url = new URL(process.env.VPAY_CARRIER_BOOKING_URL);
    if (url.protocol === "https:" && !url.username && !url.password) return { url, token };
  } catch {}
  return null;
}

async function requestCarrier(settings, id, input) {
  try {
    const response = await fetch(settings.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${settings.token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": id,
      },
      body: JSON.stringify(input),
    });
    if (!response.ok) throw new Error("Carrier rejected request");
    return await response.json();
  } catch {
    throw new ApiError(503, "Chưa nhận được phản hồi từ đối tác vận chuyển");
  }
}

async function sellerOrder(user, id, write = false) {
  const order = await deal(id);
  access(user, order);
  insist(user.address === order.seller && (!write || !user.disabled), 403, "Chỉ người bán được tạo vận đơn giao hàng");
  if (write) insist(order.phase === "Funded", 409, "Chỉ tạo vận đơn khi giao dịch đã ký quỹ và đang chờ gửi");
  return order;
}

function contact(value) {
  const phone = string(value?.phone, 30);
  const digits = phone.replace(/\D/g, "");
  insist(/^\+?[\d .()-]+$/.test(phone) && digits.length >= 8 && digits.length <= 15, 400, "Số điện thoại giao nhận không hợp lệ");
  return { name: string(value?.name, 100), phone, address: string(value?.address, 300) };
}

function bookingView(row) {
  return row ? {
    id: row.id,
    state: row.state,
    tracking: row.tracking,
    updated: row.updated,
  } : null;
}

export async function carrierBookingStatus(user, id) {
  await sellerOrder(user, id);
  return {
    enabled: Boolean(bookingConfig()),
    booking: bookingView(await one(
      `SELECT * FROM carrier_booking_requests WHERE deal=?
       ORDER BY CASE WHEN state='REJECTED' THEN 1 ELSE 0 END, updated DESC,id DESC LIMIT 1`,
      id,
    )),
  };
}

export async function quoteCarrier(user, id, body) {
  await sellerOrder(user, id, true);
  const settings = bookingConfig();
  insist(settings, 503, "Dịch vụ tạo vận đơn chưa được cấu hình");
  insist(body.shareContact === true, 400, "Cần xác nhận chia sẻ thông tin giao nhận với đối tác");
  insist(!(await one("SELECT 1 FROM shipments WHERE deal=? AND leg='outbound'", id)), 409, "Giao dịch đã có vận đơn");
  const response = await requestCarrier(settings, randomUUID(), {
    action: "quote", deal: id,
    sender: contact(body.sender), recipient: contact(body.recipient),
    weightGrams: integer(body.weightGrams, 1, 100000),
  });
  const time = now();
  insist(Array.isArray(response?.offers) && response.offers.length > 0 && response.offers.length <= 10,
    503, "Đối tác chưa trả dịch vụ hoặc báo giá hợp lệ");
  const offers = response.offers.map((offer) => {
    insist(typeof offer.priceVnd === "string" && /^(0|[1-9]\d{0,11})$/.test(offer.priceVnd), 503, "Giá vận chuyển không hợp lệ");
    return {
      id: randomUUID(),
      reference: string(offer.reference, 128),
      carrier: string(offer.carrier, 80),
      service: string(offer.service, 80),
      priceVnd: offer.priceVnd,
      expires: integer(offer.expires, time + 1, time + 86400),
    };
  });
  return atomic(async () => {
    await sellerOrder(user, id, true);
    for (const offer of offers) {
      await run(
        "INSERT INTO carrier_booking_offers(id,deal,reference,carrier,service,price_vnd,expires) VALUES(?,?,?,?,?,?,?)",
        offer.id, id, offer.reference, offer.carrier, offer.service, offer.priceVnd, offer.expires,
      );
    }
    return { offers: offers.map(({ reference, ...offer }) => offer) };
  });
}

export async function bookCarrier(user, id, body) {
  const offerId = string(body.offerId, 36);
  insist(body.confirm === true, 400, "Cần xác nhận giá vận chuyển");
  return atomic(async () => {
    await sellerOrder(user, id);
    const existing = await one("SELECT * FROM carrier_booking_requests WHERE deal=? AND offer=?", id, offerId);
    if (existing) return bookingView(existing);
    await sellerOrder(user, id, true);
    insist(bookingConfig(), 503, "Dịch vụ tạo vận đơn chưa được cấu hình");
    const offer = await one("SELECT * FROM carrier_booking_offers WHERE deal=? AND id=? AND expires>?", id, offerId, now());
    insist(offer, 409, "Báo giá đã hết hạn hoặc không thuộc giao dịch");
    insist(!(await one("SELECT 1 FROM shipments WHERE deal=? AND leg='outbound'", id)), 409, "Giao dịch đã có vận đơn");
    const time = now();
    const request = { id: randomUUID(), state: "PENDING", tracking: null, updated: time };
    const result = await run(
      `INSERT INTO carrier_booking_requests(id,deal,offer,binding,state,updated,next_attempt)
       VALUES(?,?,?,?,'PENDING',?,?) ON CONFLICT DO NOTHING`,
      request.id, id, offerId, secret(), time, time,
    );
    if (!result.changes) {
      const raced = await one("SELECT * FROM carrier_booking_requests WHERE deal=? AND offer=?", id, offerId);
      insist(raced, 409, "Một yêu cầu tạo vận đơn khác đang được xử lý");
      return bookingView(raced);
    }
    await log(id, user.address, "CarrierBookingRequested", { request: request.id, carrier: offer.carrier });
    return bookingView(request);
  });
}

export async function processCarrierBookings() {
  const settings = bookingConfig();
  if (!settings) return;
  const time = now();
  const rows = await all(
    `SELECT b.*,o.reference,o.price_vnd,o.carrier,o.expires,p.seller,p.buyer
     FROM carrier_booking_requests b JOIN carrier_booking_offers o ON o.id=b.offer JOIN deals p ON p.id=b.deal
     WHERE b.state IN ('PENDING','NEEDS_REVIEW') AND b.next_attempt<=? ORDER BY b.next_attempt,b.id LIMIT 5`,
    time,
  );
  await Promise.all(rows.map(async (job) => {
    const claim = await one(
      `UPDATE carrier_booking_requests SET next_attempt=?,attempts=attempts+1
       WHERE id=? AND state IN ('PENDING','NEEDS_REVIEW') AND next_attempt<=? RETURNING attempts`,
      time + 60, job.id, time,
    );
    if (!claim) return;
    try {
      const order = await deal(job.deal);
      const canBook = order.phase === "Funded" && Number(job.expires) > now();
      if (!canBook && claim.attempts === 1) {
        await run("UPDATE carrier_booking_requests SET state='REJECTED',updated=? WHERE id=?", now(), job.id);
        await log(job.deal, order.seller, "CarrierBookingRejected", { request: job.id });
        return;
      }
      const result = await requestCarrier(settings, job.id, {
        action: canBook ? "book" : "lookup", deal: job.deal, leg: "outbound", quote: job.reference, priceVnd: job.price_vnd,
        binding: job.binding, sender: job.seller, recipient: job.buyer,
      });
      insist(result?.quote === job.reference && ["BOOKED", "REJECTED"].includes(result.state), 503, "Kết quả vận đơn không xác định");
      await atomic(async () => {
        const order = await deal(job.deal);
        const current = await one("SELECT state FROM carrier_booking_requests WHERE id=?", job.id);
        if (current.state === "BOOKED" || current.state === "REJECTED") return;
        if (result.state === "REJECTED") {
          await run("UPDATE carrier_booking_requests SET state='REJECTED',updated=? WHERE id=?", now(), job.id);
          await log(job.deal, order.seller, "CarrierBookingRejected", { request: job.id });
          return;
        }
        const tracking = string(result.tracking, 80).toUpperCase();
        insist(result.priceVnd === job.price_vnd && /^[A-Z0-9-]{5,80}$/.test(tracking), 503, "Mã vận đơn hoặc phí của đối tác không khớp");
        const stored = await run(
          `INSERT INTO shipments(deal,leg,tracking,binding,status,provider,carrier_registered_at)
           VALUES(?,'outbound',?,?,'Declared','relay',?) ON CONFLICT DO NOTHING`,
          job.deal, tracking, job.binding, now(),
        );
        insist(stored.changes, 409, "Vận đơn trả về đã được liên kết");
        await run("UPDATE carrier_booking_requests SET state='BOOKED',tracking=?,updated=? WHERE id=?", tracking, now(), job.id);
        await log(job.deal, order.seller, "LabelDeclared", { leg: "outbound", tracking, provider: "relay", carrier: job.carrier });
        if (order.phase !== "Funded") await alert(order, "CarrierBookingStateChanged");
      });
    } catch {
      await run(
        `UPDATE carrier_booking_requests SET state=?,next_attempt=?,updated=?
         WHERE id=? AND state IN ('PENDING','NEEDS_REVIEW')`,
        claim.attempts < 3 ? "PENDING" : "NEEDS_REVIEW",
        now() + Math.min(3600, 30 * 2 ** Math.min(claim.attempts, 7)), now(), job.id,
      );
      if (claim.attempts >= 3) await alert(await deal(job.deal), "CarrierBookingNeedsReview");
    }
  }));
}
