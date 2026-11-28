import {
  MOCK_ARBITRATION_CASES,
  MOCK_CONTRACT_ID,
  MOCK_DISPUTES,
  MOCK_TRANSACTIONS,
  MOCK_WALLET_STATE,
} from "@/data/mock/vpay-data";
import { VPAY_ROUTES } from "@/lib/routes";
import type {
  AdminArbitratorMember,
  AdminAuditLogEntry,
  AdminReconciliationItem,
  AdminShippingMonitorItem,
  AdminSystemConfig,
  AdminSystemMetrics,
  AdminUserRecord,
  ArbitrationCase,
  ArbitrationHistoryEntry,
  DisputeCase,
  EscrowLifecycleBranch,
  EscrowLifecycleStep,
  EscrowReceiptRecord,
  EscrowTransaction,
  FaqItem,
  FinanceLedgerItem,
  HowItWorksStep,
  PolicyDocument,
  PricingTier,
  ReturnShipmentCase,
  SecondaryDisputeRecord,
  SecuritySession,
  StellarContractTelemetry,
  UserSettingsPreferences,
  VPayAccountProfile,
  VPayNotification,
} from "@/types/vpay";

/* ---------------------------------------------------------------------------
 * Screens 02–05: Public Marketing, Pricing, Help & Policies
 * ------------------------------------------------------------------------- */

export const EXTENDED_HOW_IT_WORKS_STEPS: HowItWorksStep[] = [
  {
    step: 1,
    code: "BƯỚC 01",
    title: "Khởi tạo thỏa thuận ký quỹ",
    actor: "Người bán / Người mua",
    summary:
      "Người tạo đơn nhập thông tin hàng hóa, giá trị VND, điều kiện kiểm tra và thời hạn hậu kiểm (24h / 48h / 72h). Hệ thống sinh mã hợp đồng và liên kết mời duy nhất.",
    protectionHighlight:
      "Điều khoản đóng băng chống sửa đổi sau khi hai bên xác nhận.",
    stellarAction: "create_escrow()",
  },
  {
    step: 2,
    code: "BƯỚC 02",
    title: "Nạp tiền ký quỹ qua VietQR",
    actor: "Người mua",
    summary:
      "Người mua mở liên kết mời, đối chiếu thông số sản phẩm và quét mã VietQR bằng bất kỳ ứng dụng ngân hàng Việt Nam nào. Tiền được ghi nhận vào tài khoản ký quỹ an toàn.",
    protectionHighlight:
      "Tiền đang được ký quỹ an toàn — người bán chưa thể rút khi chưa giao hàng đạt chuẩn.",
    stellarAction: "fund_escrow()",
  },
  {
    step: 3,
    code: "BƯỚC 03",
    title: "Giao nhận & Đối soát vận đơn",
    actor: "Người bán & Đơn vị vận chuyển",
    summary:
      "Người bán đính kèm ảnh đóng gói và mã vận đơn GHTK, GHN hoặc Viettel Post. Hệ thống đồng bộ trạng thái vận chuyển theo thời gian thực.",
    protectionHighlight:
      "Tự động hoàn tiền nếu người bán không gửi hàng đúng cam kết.",
    stellarAction: "mark_shipped()",
  },
  {
    step: 4,
    code: "BƯỚC 04",
    title: "Cửa sổ hậu kiểm 72 giờ",
    actor: "Người mua",
    summary:
      "Ngay khi đơn vị vận chuyển báo giao thành công, đồng hồ hậu kiểm 72h bắt đầu đếm ngược. Người mua quay video mở hộp và kiểm tra kỹ chất lượng sản phẩm.",
    protectionHighlight:
      "Quyền mở khiếu nại và đóng băng giải ngân chỉ với 1 thao tác.",
    stellarAction: "start_inspection_window()",
  },
  {
    step: 5,
    code: "BƯỚC 05",
    title: "Giải ngân hoặc Trọng tài phân xử",
    actor: "Hệ thống / Hội đồng Trọng tài",
    summary:
      "Nếu người mua xác nhận hài lòng (hoặc hết 72h không khiếu nại), tiền tự động giải ngân về tài khoản ngân hàng người bán. Nếu có tranh chấp, Trọng tài phân xử dựa trên bằng chứng SHA-256.",
    protectionHighlight:
      "Mọi lệnh giải ngân hoặc hoàn tiền đều được ký số Multi-Sig và lưu biên nhận.",
    stellarAction: "confirm_delivery() / resolve_dispute()",
  },
];

export const EXTENDED_PRICING_TIERS: PricingTier[] = [
  {
    id: "tier-standard",
    name: "Giao dịch tiêu chuẩn",
    rangeLabel: "Từ 500.000 ₫ – 20.000.000 ₫",
    feeRateLabel: "1,5%",
    minFeeVnd: 15000,
    description:
      "Phù hợp cho mua bán đồ công nghệ, đồng hồ, thiết bị nhiếp ảnh, đồ sưu tầm giữa các cá nhân.",
    features: [
      "Hậu kiểm 24h – 72h tùy chọn",
      "Thanh toán VietQR 24/7 miễn phí chuyển khoản",
      "Lưu trữ bằng chứng đối soát SHA-256",
      "Bảo vệ hoàn tiền 100% khi sai mô tả",
    ],
  },
  {
    id: "tier-pro",
    name: "Giao dịch giá trị cao",
    rangeLabel: "Trên 20.000.000 ₫ – 200.000.000 ₫",
    feeRateLabel: "1,2%",
    minFeeVnd: 300000,
    recommended: true,
    description:
      "Tối ưu cho MacBook, máy ảnh chuyên nghiệp, xe máy hoặc hàng hóa giá trị cao cần thẩm định ưu tiên.",
    features: [
      "Tất cả quyền lợi gói Tiêu chuẩn",
      "Chia phí linh hoạt (Mua / Bán / Chia đôi 50-50)",
      "Ưu tiên Hội đồng Trọng tài xử lý trong 24h SLA",
      "Xuất biên nhận điện tử & chứng từ đối soát đầy đủ",
    ],
  },
  {
    id: "tier-merchant",
    name: "Đối tác cửa hàng (Verified Shop)",
    rangeLabel: "Từ 30 giao dịch / tháng trở lên",
    feeRateLabel: "0,9%",
    minFeeVnd: 15000,
    description:
      "Dành cho shop chuyên nghiệp muốn tăng tỷ lệ chốt đơn chuyển khoản trả trước bằng huy hiệu bảo vệ VPay.",
    features: [
      "Tạo đơn hàng loạt & liên kết QR thương hiệu",
      "Đối soát giải ngân tự động về tài khoản doanh nghiệp",
      "Dashboard quản trị vận đơn & tỷ lệ hoàn hàng",
      "Hỗ trợ API tích hợp & Webhook trạng thái",
    ],
  },
];

export const EXTENDED_HELP_FAQS: FaqItem[] = [
  {
    id: "faq-ext-1",
    category: "ESCROW",
    categoryLabel: "Cơ chế ký quỹ",
    question: "Tiền đang được ký quỹ được giữ ở đâu và ai có quyền rút?",
    answer:
      "Số tiền VND bạn thanh toán qua VietQR được ghi nhận vào tài khoản ký quỹ tách biệt và khóa tương ứng trên hợp đồng thông minh Soroban. Không một cá nhân nào — kể cả nhân viên VPay — có thể đơn phương rút tiền khi chưa có xác nhận nhận hàng của người mua hoặc phán quyết Multi-Sig của Hội đồng Trọng tài.",
  },
  {
    id: "faq-ext-2",
    category: "VIETQR",
    categoryLabel: "Thanh toán VietQR",
    question: "Tôi có cần biết tiền mã hóa hay ví blockchain để dùng VPay không?",
    answer:
      "Hoàn toàn không. Bạn chỉ cần ứng dụng ngân hàng Việt Nam hỗ trợ VietQR (MB, Vietcombank, Techcombank, BIDV, TPBank, Momo, ZaloPay...) để nạp và nhận tiền bằng VND. Hạ tầng Stellar / Soroban vận hành âm thầm phía sau để đảm bảo tính minh bạch và không thể sửa đổi.",
  },
  {
    id: "faq-ext-3",
    category: "INSPECTION",
    categoryLabel: "Hậu kiểm 72h",
    question:
      "Nếu người mua nhận hàng xong nhưng quên bấm Xác nhận hài lòng thì sao?",
    answer:
      "Hệ thống gửi thông báo nhắc trước 12 giờ và 2 giờ khi sắp hết cửa sổ hậu kiểm. Nếu hết 72 giờ mà người mua không mở khiếu nại, hợp đồng tự động giải ngân 100% cho người bán.",
  },
  {
    id: "faq-ext-4",
    category: "DISPUTE",
    categoryLabel: "Tranh chấp & Hoàn hàng",
    question: "Trong trường hợp phải hoàn trả hàng, tiền được giữ thế nào?",
    answer:
      "Tiền vẫn tiếp tục đóng băng trong ký quỹ suốt quá trình người mua gửi trả hàng và người bán kiểm tra hàng hoàn. Chỉ khi người bán xác nhận nhận lại đúng hiện trạng (hoặc Trọng tài phân xử khiếu nại thứ cấp), tiền mới được hoàn về tài khoản người mua.",
  },
  {
    id: "faq-ext-5",
    category: "STELLAR",
    categoryLabel: "Đối soát Stellar",
    question: "Mã băm SHA-256 trên bằng chứng và Stellar Explorer dùng để làm gì?",
    answer:
      "Mỗi video mở hộp, ảnh chụp hoặc biên nhận giải ngân đều được tính toán mã băm SHA-256 và neo dấu vết lên sổ cái Stellar. Điều này chứng minh bằng chứng không bị chỉnh sửa hoặc tráo đổi sau thời điểm nộp.",
  },
];

export const EXTENDED_POLICY_DOCUMENTS: PolicyDocument[] = [
  {
    id: "pol-escrow",
    slug: "quy-che-ky-quy",
    title: "Quy chế vận hành Tài khoản Ký quỹ & Hậu kiểm 72 giờ",
    version: "v2.4",
    updatedAt: "2026-11-01T00:00:00+07:00",
    summary:
      "Quy định về điều kiện khởi tạo hợp đồng, thời hạn nạp tiền VietQR, khóa quỹ và cơ chế giải ngân tự động.",
    sections: [
      {
        heading: "1. Nguyên tắc khóa tiền hai chiều",
        body: "Khoản tiền ký quỹ chỉ được kích hoạt trạng thái Đã khóa khi hệ thống ngân hàng đối tác xác nhận giao dịch VietQR khớp mã tham chiếu và số tiền quy định.",
      },
      {
        heading: "2. Thời hạn bàn giao vận chuyển",
        body: "Người bán có nghĩa vụ cập nhật mã vận đơn hợp lệ trong vòng 48 giờ kể từ khi giao dịch chuyển sang trạng thái Đã khóa ký quỹ (trừ khi hai bên có thỏa thuận khác).",
      },
      {
        heading: "3. Quyền lợi trong cửa sổ hậu kiểm",
        body: "Thời gian hậu kiểm mặc định là 72 giờ (có thể chọn 24h hoặc 48h khi lập đơn). Trong thời gian này, người mua có toàn quyền xác nhận giải ngân sớm hoặc mở khiếu nại đóng băng quỹ.",
      },
    ],
  },
  {
    id: "pol-arbitration",
    slug: "quy-tac-trong-tai",
    title: "Bộ quy tắc Thẩm định Bằng chứng & Phán quyết Trọng tài VPay",
    version: "v1.9",
    updatedAt: "2026-11-10T00:00:00+07:00",
    summary:
      "Chuẩn mực đánh giá video mở hộp liền mạch, đối soát vận đơn và quy trình ký Multi-Sig 2/3 của Hội đồng Trọng tài.",
    sections: [
      {
        heading: "1. Tiêu chuẩn video mở hộp hợp lệ",
        body: "Video cần quay liên tục không cắt ghép, thể hiện rõ 6 mặt kiện hàng còn nguyên tem niêm phong, mã vận đơn và quá trình kiểm tra lỗi hoặc serial máy.",
      },
      {
        heading: "2. Ba hình thức phán quyết",
        body: "Hội đồng có thể ra phán quyết: (a) Hoàn 100% cho người mua (có hoặc không kèm điều kiện hoàn hàng), (b) Giải ngân 100% cho người bán, hoặc (c) Chia tỷ lệ bồi hoàn dựa trên mức độ sai lệch thực tế.",
      },
    ],
  },
  {
    id: "pol-privacy",
    slug: "bao-mat-du-lieu",
    title: "Chính sách Bảo mật Dữ liệu & eKYC (Nghị định 13/2023/NĐ-CP)",
    version: "v2.1",
    updatedAt: "2026-10-15T00:00:00+07:00",
    summary:
      "Cam kết mã hóa thông tin ngân hàng, che danh tính trên sổ cái công khai và lưu trữ bằng chứng an toàn.",
    sections: [
      {
        heading: "1. Tách biệt dữ liệu định danh và sổ cái",
        body: "Thông tin CCCD, số tài khoản ngân hàng và video bằng chứng không bao giờ được đưa lên blockchain công khai; sổ cái Stellar chỉ lưu mã băm SHA-256 và định danh hợp đồng ẩn danh.",
      },
    ],
  },
];

/* ---------------------------------------------------------------------------
 * Screens 06–10 & 47–48: Account, Onboarding, Security & Notifications
 * ------------------------------------------------------------------------- */

export const EXTENDED_USER_PROFILE: VPayAccountProfile = {
  id: "usr-buyer-01",
  fullName: "Trần Lê Bảo Anh",
  email: "baoanh.tran@vpay.vn",
  phone: "0988 412 341",
  role: "BUYER",
  kycLevel: "LEVEL_2",
  kycStatusLabel: "Đã xác thực eKYC Cấp 2 (CCCD gắn chip + Khuôn mặt)",
  defaultBank: {
    bankCode: "TCB",
    bankName: "Techcombank (NH TMCP Kỹ Thương VN)",
    accountNumber: "1903 6688 9941 02",
    accountHolder: "TRAN LE BAO ANH",
  },
  linkedWallet: MOCK_WALLET_STATE,
  twoFactorEnabled: true,
  passkeyCount: 2,
  createdAt: "2026-03-14T08:00:00+07:00",
};

export const EXTENDED_SECURITY_SESSIONS: SecuritySession[] = [
  {
    id: "sess-1",
    deviceName: "Chrome 131 • Windows 11 Pro",
    location: "TP. Hồ Chí Minh, Việt Nam",
    ipMasked: "115.79.***.142",
    lastActiveAt: "2026-11-27T12:45:00+07:00",
    current: true,
  },
  {
    id: "sess-2",
    deviceName: "Safari • iPhone 15 Pro (Passkey FaceID)",
    location: "TP. Hồ Chí Minh, Việt Nam",
    ipMasked: "14.161.***.88",
    lastActiveAt: "2026-11-27T09:12:00+07:00",
    current: false,
  },
  {
    id: "sess-3",
    deviceName: "Edge • MacBook Air M2",
    location: "Hà Nội, Việt Nam",
    ipMasked: "42.113.***.27",
    lastActiveAt: "2026-11-24T21:05:00+07:00",
    current: false,
  },
];

export const EXTENDED_USER_SETTINGS: UserSettingsPreferences = {
  notifyEmail: true,
  notifyZaloSms: true,
  notifyPushBrowser: true,
  autoConfirmReminderHours: 12,
  preferredPaymentMethod: "VIETQR_VND",
  showUsdcEquivalent: true,
  compactTables: false,
};

export const EXTENDED_NOTIFICATIONS: VPayNotification[] = [
  {
    id: "noti-1",
    category: "ESCROW",
    title: "Cửa sổ hậu kiểm 72h còn 18 giờ — Giao dịch VP-2026-882914",
    message:
      "MacBook Pro 14 M3 Pro đã giao thành công. Vui lòng kiểm tra và bấm Xác nhận hài lòng hoặc mở khiếu nại trước 16:12 ngày 29/11.",
    href: VPAY_ROUTES.APP_INSPECTION("tx-882914"),
    read: false,
    priority: "HIGH",
    createdAt: "2026-11-27T11:30:00+07:00",
  },
  {
    id: "noti-2",
    category: "DISPUTE",
    title: "Trọng tài đã xác thực 3 tệp bằng chứng SHA-256 (KN-2026-4401)",
    message:
      "Hồ sơ tranh chấp iPhone 15 Pro Max đang chờ cập nhật vận đơn hoàn trả hàng để thực thi hoàn tiền 24.900.000 ₫.",
    href: VPAY_ROUTES.APP_DISPUTE_DETAIL("dsp-4401"),
    read: false,
    priority: "HIGH",
    createdAt: "2026-11-27T09:15:00+07:00",
  },
  {
    id: "noti-3",
    category: "SHIPPING",
    title: "Đơn VP-2026-882918 đang trung chuyển tới Đà Nẵng",
    message:
      "Viettel Post (VTP994827102) cập nhật kiện hàng đã tới Trung tâm khai thác miền Trung.",
    href: VPAY_ROUTES.APP_TX_TRACKING("tx-882918"),
    read: true,
    priority: "NORMAL",
    createdAt: "2026-11-27T07:10:00+07:00",
  },
  {
    id: "noti-4",
    category: "FINANCE",
    title: "Biên nhận giải ngân #BN-2026-882890 đã phát hành",
    message:
      "Khoản 27.900.000 ₫ cho đơn iPad Pro M4 đã đối soát thành công và lưu chứng từ điện tử.",
    href: VPAY_ROUTES.APP_FINANCE_RECEIPT("fin-882890"),
    read: true,
    priority: "NORMAL",
    createdAt: "2026-11-20T18:25:00+07:00",
  },
  {
    id: "noti-5",
    category: "SECURITY",
    title: "Đăng nhập mới từ Chrome trên Windows 11 Pro",
    message:
      "Phiên đăng nhập được xác thực bằng Passkey tại TP. Hồ Chí Minh lúc 12:45.",
    href: VPAY_ROUTES.APP_SECURITY,
    read: true,
    priority: "NORMAL",
    createdAt: "2026-11-27T12:45:00+07:00",
  },
];

/* ---------------------------------------------------------------------------
 * Extended Transactions covering all 11 EscrowStatus values (Screens 22–26)
 * ------------------------------------------------------------------------- */

export const EXTENDED_EXTRA_TRANSACTIONS: EscrowTransaction[] = [
  {
    id: "tx-882930",
    code: "VP-2026-882930",
    inviteToken: "VPAY-INV-8829F",
    title: "Tai nghe Sony WH-1000XM5 Chính hãng (Likenew Fullbox)",
    category: "Âm thanh & Tai nghe",
    description: "Màu bạc Platinum Silver, mua tại Sony Center tháng 09/2026.",
    conditionNotes: "Bao test chống ồn ANC và pin trong 48 giờ.",
    amountVnd: 5400000,
    escrowFeeVnd: 81000,
    feePayer: "BUYER",
    paymentMethod: "VIETQR_VND",
    status: "PENDING_BUYER_JOIN",
    inspectionHours: 48,
    seller: MOCK_TRANSACTIONS[0].seller,
    stellarContractId: MOCK_CONTRACT_ID,
    stellarRefs: [],
    timeline: [
      {
        id: "tl-701",
        title: "Đã tạo liên kết mời giao dịch",
        description: "Đang chờ người mua mở liên kết và xác nhận điều khoản.",
        timestamp: "2026-11-27T12:10:00+07:00",
        actor: "SELLER",
        status: "active",
      },
    ],
    createdAt: "2026-11-27T12:10:00+07:00",
    updatedAt: "2026-11-27T12:10:00+07:00",
  },
  {
    id: "tx-882875",
    code: "VP-2026-882875",
    inviteToken: "VPAY-INV-8828R",
    title: "Card đồ họa RTX 4070 Super ASUS Dual OC 12GB",
    category: "Linh kiện PC & Gaming",
    description: "Fullbox còn bảo hành An Phát đến 05/2028.",
    conditionNotes: "Test FurMark 30 phút và kiểm tra tem bảo hành.",
    amountVnd: 16500000,
    escrowFeeVnd: 247500,
    feePayer: "SPLIT",
    paymentMethod: "VIETQR_VND",
    status: "REFUNDED",
    inspectionHours: 72,
    seller: MOCK_TRANSACTIONS[1].seller,
    buyer: MOCK_TRANSACTIONS[0].buyer,
    stellarContractId: MOCK_CONTRACT_ID,
    stellarRefs: [
      {
        hash: "3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d",
        contractId: MOCK_CONTRACT_ID,
        network: "TESTNET",
        ledger: 1838920,
        method: "resolve_dispute",
        timestamp: "2026-11-15T16:40:00+07:00",
        explorerUrl:
          "https://stellar.expert/explorer/testnet/tx/3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d",
      },
    ],
    timeline: [
      {
        id: "tl-801",
        title: "Hoàn tiền 100% về tài khoản người mua",
        description:
          "Người bán không gửi hàng trong thời hạn cam kết. Hệ thống đã hoàn trả 16.500.000 ₫.",
        timestamp: "2026-11-15T16:40:00+07:00",
        actor: "STELLAR_CONTRACT",
        stellarTxHash:
          "3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d",
        status: "completed",
      },
    ],
    createdAt: "2026-11-12T10:00:00+07:00",
    updatedAt: "2026-11-15T16:40:00+07:00",
  },
  {
    id: "tx-882860",
    code: "VP-2026-882860",
    inviteToken: "VPAY-INV-8828C",
    title: "Nintendo Switch OLED Zelda Tears of the Kingdom Edition",
    category: "Máy chơi game Console",
    description: "Bản giới hạn full phụ kiện Dock, Joy-Con.",
    conditionNotes: "Hủy theo thỏa thuận trước khi nạp tiền.",
    amountVnd: 7200000,
    escrowFeeVnd: 108000,
    feePayer: "BUYER",
    paymentMethod: "VIETQR_VND",
    status: "CANCELLED",
    inspectionHours: 48,
    seller: MOCK_TRANSACTIONS[0].seller,
    stellarContractId: MOCK_CONTRACT_ID,
    stellarRefs: [],
    timeline: [
      {
        id: "tl-901",
        title: "Giao dịch đã hủy trước khi thanh toán",
        description: "Người mua yêu cầu đổi sang giao dịch trực tiếp.",
        timestamp: "2026-11-10T14:00:00+07:00",
        actor: "BUYER",
        status: "danger",
      },
    ],
    createdAt: "2026-11-10T11:20:00+07:00",
    updatedAt: "2026-11-10T14:00:00+07:00",
  },
];

export const ALL_EXTENDED_TRANSACTIONS: EscrowTransaction[] = [
  ...MOCK_TRANSACTIONS,
  ...EXTENDED_EXTRA_TRANSACTIONS,
];

/* ---------------------------------------------------------------------------
 * Screen 24: Reusable 10-Step Normal + 14-Branch Lifecycle Definitions
 * ------------------------------------------------------------------------- */

export const EXTENDED_LIFECYCLE_NORMAL_STEPS: EscrowLifecycleStep[] = [
  {
    stepNumber: 1,
    id: "step-1-create",
    title: "Khởi tạo hợp đồng ký quỹ",
    subtitle: "Thiết lập mô tả sản phẩm, giá trị VND & thời hạn hậu kiểm",
    actorLabel: "Người bán / Người tạo đơn",
    escrowStatuses: ["DRAFT", "PENDING_BUYER_JOIN"],
    stellarMethod: "create_escrow",
  },
  {
    stepNumber: 2,
    id: "step-2-join",
    title: "Người mua tham gia & Ký thỏa thuận",
    subtitle: "Xác nhận điều khoản kiểm tra hàng và chính sách hoàn trả",
    actorLabel: "Người mua",
    escrowStatuses: ["PENDING_BUYER_JOIN"],
  },
  {
    stepNumber: 3,
    id: "step-3-vietqr",
    title: "Tạo phiên thanh toán VietQR",
    subtitle: "Sinh mã QR ngân hàng kèm nội dung đối soát tự động",
    actorLabel: "Hệ thống VPay",
    escrowStatuses: ["AWAITING_PAYMENT"],
    slaLabel: "Hiệu lực 24h",
  },
  {
    stepNumber: 4,
    id: "step-4-locked",
    title: "Tiền đã khóa trong tài khoản ký quỹ",
    subtitle: "Đối soát ngân hàng thành công & khóa quỹ tương ứng trên Soroban",
    actorLabel: "Hệ thống & Hợp đồng thông minh",
    escrowStatuses: ["ESCROW_LOCKED"],
    stellarMethod: "fund_escrow",
  },
  {
    stepNumber: 5,
    id: "step-5-ship-handover",
    title: "Người bán bàn giao vận chuyển",
    subtitle: "Tải ảnh đóng gói niêm phong & cập nhật mã vận đơn GHTK/GHN/VTP",
    actorLabel: "Người bán",
    escrowStatuses: ["SHIPPING"],
    stellarMethod: "mark_shipped",
    slaLabel: "Tối đa 48h",
  },
  {
    stepNumber: 6,
    id: "step-6-in-transit",
    title: "Theo dõi vận chuyển liên tỉnh",
    subtitle: "Webhook đồng bộ hành trình kiện hàng theo thời gian thực",
    actorLabel: "Đơn vị vận chuyển",
    escrowStatuses: ["SHIPPING"],
  },
  {
    stepNumber: 7,
    id: "step-7-delivered",
    title: "Giao hàng thành công & Mở hậu kiểm",
    subtitle: "Kích hoạt đồng hồ đếm ngược 72 giờ bảo vệ người mua",
    actorLabel: "Hệ thống VPay",
    escrowStatuses: ["INSPECTION_72H"],
  },
  {
    stepNumber: 8,
    id: "step-8-inspection",
    title: "Người mua hậu kiểm sản phẩm",
    subtitle: "Quay video mở hộp, đối chiếu serial & tích checklist kiểm tra",
    actorLabel: "Người mua",
    escrowStatuses: ["INSPECTION_72H"],
    slaLabel: "24h – 72h",
  },
  {
    stepNumber: 9,
    id: "step-9-release",
    title: "Xác nhận hài lòng & Giải ngân",
    subtitle: "Người mua xác nhận hoặc hết hạn hậu kiểm — chuyển tiền về người bán",
    actorLabel: "Người mua / Hệ thống",
    escrowStatuses: ["COMPLETED"],
    stellarMethod: "confirm_delivery",
  },
  {
    stepNumber: 10,
    id: "step-10-receipt",
    title: "Hoàn tất & Lưu biên nhận đối soát",
    subtitle: "Phát hành biên nhận điện tử kèm mã chứng thực on-chain",
    actorLabel: "Hệ thống VPay",
    escrowStatuses: ["COMPLETED"],
  },
];

export const EXTENDED_LIFECYCLE_BRANCHES: EscrowLifecycleBranch[] = [
  {
    id: "br-01",
    code: "N1",
    group: "CANCEL_EXPIRE",
    groupLabel: "Hủy & Hết hạn",
    fromStepNumber: 2,
    title: "Hủy đơn trước khi nạp tiền",
    triggerCondition: "Một trong hai bên chủ động hủy khi tiền chưa vào ký quỹ",
    outcome: "Đóng hợp đồng ngay lập tức, không phát sinh phí dịch vụ.",
    severity: "info",
  },
  {
    id: "br-02",
    code: "N2",
    group: "CANCEL_EXPIRE",
    groupLabel: "Hủy & Hết hạn",
    fromStepNumber: 3,
    title: "Quá hạn thanh toán VietQR 24h",
    triggerCondition: "Người mua không chuyển khoản trong thời gian hiệu lực QR",
    outcome: "Phiên VietQR hết hạn, hợp đồng chuyển trạng thái Đã hủy.",
    severity: "warning",
  },
  {
    id: "br-03",
    code: "N3",
    group: "CANCEL_EXPIRE",
    groupLabel: "Hủy & Hết hạn",
    fromStepNumber: 5,
    title: "Người bán không giao hàng đúng hạn",
    triggerCondition: "Quá 48h sau khi khóa tiền mà chưa có mã vận đơn hợp lệ",
    outcome: "Người mua có quyền hủy đơn và nhận hoàn tiền ký quỹ 100%.",
    severity: "warning",
  },
  {
    id: "br-04",
    code: "N4",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Mở khiếu nại trong cửa sổ hậu kiểm",
    triggerCondition: "Hàng sai mô tả, thiếu phụ kiện, hư hỏng hoặc không nhận được",
    outcome: "Đóng băng giải ngân tức thì trên hợp đồng ký quỹ.",
    severity: "danger",
  },
  {
    id: "br-05",
    code: "N5",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Bổ sung bằng chứng SHA-256",
    triggerCondition: "Người mua/bán tải video unbox, hóa đơn, ảnh chụp đối chứng",
    outcome: "Tính mã băm SHA-256 chống chỉnh sửa trước khi phân xử.",
    severity: "info",
  },
  {
    id: "br-06",
    code: "N6",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Người bán phản hồi & Đề xuất thương lượng",
    triggerCondition: "Người bán phản hồi trong SLA 48h để giữ nguyên hoặc giảm giá",
    outcome: "Nếu hai bên đồng thuận mức bồi hoàn, hệ thống tất toán nhanh.",
    severity: "emerald",
  },
  {
    id: "br-07",
    code: "N7",
    group: "DISPUTE_NEGOTIATION",
    groupLabel: "Khiếu nại & Hòa giải",
    fromStepNumber: 8,
    title: "Người mua rút khiếu nại (Hòa giải thành)",
    triggerCondition: "Người bán đã bù phụ kiện hoặc giải thích thỏa đáng",
    outcome: "Mở băng hợp đồng và giải ngân 100% cho người bán.",
    severity: "emerald",
  },
  {
    id: "br-08",
    code: "N8",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 8,
    title: "Chuyển Hội đồng Trọng tài phân xử",
    triggerCondition: "Hết 48h thương lượng không thành hoặc có yêu cầu trọng tài",
    outcome: "Hồ sơ vào hàng đợi thẩm định theo SLA ưu tiên.",
    severity: "warning",
  },
  {
    id: "br-09",
    code: "N9",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 9,
    title: "Phán quyết: Giải ngân 100% Người bán",
    triggerCondition: "Bằng chứng cho thấy hàng đúng mô tả hoặc khiếu nại không hợp lệ",
    outcome: "Multi-Sig 2/3 thực thi chuyển toàn bộ quỹ cho người bán.",
    severity: "emerald",
  },
  {
    id: "br-10",
    code: "N10",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 9,
    title: "Phán quyết: Chia tỷ lệ linh hoạt (Split)",
    triggerCondition: "Lỗi nhỏ có thể khắc phục (trầy xước nhẹ, thiếu phụ kiện phụ)",
    outcome: "Hoàn một phần % cho người mua và giải ngân phần còn lại cho người bán.",
    severity: "info",
  },
  {
    id: "br-11",
    code: "N11",
    group: "ARBITRATION_VERDICT",
    groupLabel: "Trọng tài & Phán quyết",
    fromStepNumber: 9,
    title: "Phán quyết: Hoàn 100% (Không cần trả hàng)",
    triggerCondition: "Hàng thất lạc, giao sai hoàn toàn hoặc vi phạm giả mạo nghiêm trọng",
    outcome: "Thực thi hoàn tiền ngay về tài khoản ngân hàng người mua.",
    severity: "danger",
  },
  {
    id: "br-12",
    code: "N12",
    group: "RETURN_SECONDARY",
    groupLabel: "Hoàn hàng & Thứ cấp",
    fromStepNumber: 9,
    title: "Hoàn tiền kèm điều kiện hoàn trả hàng",
    triggerCondition: "Trọng tài hoặc hai bên thống nhất thu hồi sản phẩm",
    outcome: "Quỹ tiếp tục giữ trong ký quỹ cho tới khi hoàn tất vận chuyển ngược.",
    severity: "warning",
  },
  {
    id: "br-13",
    code: "N13",
    group: "RETURN_SECONDARY",
    groupLabel: "Hoàn hàng & Thứ cấp",
    fromStepNumber: 9,
    title: "Người mua gửi trả & Người bán kiểm hàng hoàn",
    triggerCondition: "Người mua cập nhật mã vận đơn hoàn; người bán kiểm tra trong 48h",
    outcome: "Người bán xác nhận nguyên vẹn → Hoàn tiền 100% cho người mua.",
    severity: "emerald",
  },
  {
    id: "br-14",
    code: "N14",
    group: "RETURN_SECONDARY",
    groupLabel: "Hoàn hàng & Thứ cấp",
    fromStepNumber: 9,
    title: "Khiếu nại thứ cấp về hàng hoàn trả",
    triggerCondition: "Người bán báo hàng hoàn bị tráo đổi, vỡ hỏng hoặc thiếu linh kiện",
    outcome: "Hội đồng Trọng tài tái thẩm định video đóng gói hoàn để phân bổ quỹ cuối.",
    severity: "danger",
  },
];

/* ---------------------------------------------------------------------------
 * Screens 32–37: Return Logistics & Secondary Disputes
 * ------------------------------------------------------------------------- */

export const EXTENDED_RETURN_CASES: ReturnShipmentCase[] = [
  {
    id: "ret-4401",
    disputeId: "dsp-4401",
    disputeCode: "KN-2026-4401",
    transactionId: "tx-882905",
    transactionCode: "VP-2026-882905",
    transactionTitle: "iPhone 15 Pro Max 256GB Titan Tự Nhiên (Fullbox LL/A)",
    amountVnd: 24900000,
    status: "SELLER_INSPECTING",
    carrier: "Giao Hàng Nhanh (GHN)",
    trackingCode: "GHN-RET-992014",
    returnAddress:
      "Đỗ Hoàng Long (MobileHub) — 412 Sư Vạn Hạnh, P. 12, Q. 10, TP. HCM",
    shippedAt: "2026-11-26T15:20:00+07:00",
    deliveredAt: "2026-11-27T10:05:00+07:00",
    inspectionDeadlineAt: "2026-11-29T10:05:00+07:00",
    buyerPackagingHash:
      "a7f9c12d8e4b60931f5e2a4c7d8b9012e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8",
    sellerInspectionNotes:
      "Đã nhận kiện hàng hoàn trả từ GHN lúc 10:05, đang quay video kiểm tra IMEI và tình trạng iCloud.",
    checklist: [
      {
        id: "ret-chk-1",
        label: "Tem niêm phong hoàn hàng còn nguyên vẹn",
        passed: true,
      },
      {
        id: "ret-chk-2",
        label: "Số IMEI / Serial trùng khớp với đơn xuất ban đầu",
        passed: true,
      },
      {
        id: "ret-chk-3",
        label: "Máy đã đăng xuất iCloud và đặt lại cài đặt gốc",
        passed: null,
      },
      {
        id: "ret-chk-4",
        label: "Đầy đủ hộp và phụ kiện cáp USB-C theo đơn",
        passed: null,
      },
    ],
  },
];

export const EXTENDED_SECONDARY_DISPUTES: SecondaryDisputeRecord[] = [
  {
    id: "sec-101",
    disputeId: "dsp-4388",
    returnId: "ret-4388",
    transactionCode: "VP-2026-882812",
    openedBy: "SELLER",
    reason:
      "Hàng hoàn trả bị nứt góc kính lưng do người mua đóng gói không có chống sốc.",
    claimedDamageVnd: 2800000,
    status: "RESOLVED_COMPENSATION",
    evidenceCount: 4,
    createdAt: "2026-11-18T14:20:00+07:00",
  },
];

/* ---------------------------------------------------------------------------
 * Screens 38–40: Finance Ledger, Receipts & Verification
 * ------------------------------------------------------------------------- */

export const EXTENDED_FINANCE_LEDGER: FinanceLedgerItem[] = [
  {
    id: "fin-882890",
    referenceCode: "GD-2026-882890",
    transactionId: "tx-882890",
    transactionCode: "VP-2026-882890",
    transactionTitle: "iPad Pro M4 11 inch Wi-Fi 256GB + Apple Pencil Pro",
    type: "SELLER_PAYOUT",
    direction: "OUTFLOW",
    amountVnd: 27900000,
    feeVnd: 418500,
    netVnd: 27481500,
    usdcEquivalent: 1098.43,
    channel: "VIETQR_BANK",
    bankAccountMasked: "MB Bank •••• 6789",
    status: "COMPLETED",
    stellarTxHash:
      "8f1e2d3c4b5a69788796a5b4c3d2e1f09876543210fedcba0123456789abcdef",
    createdAt: "2026-11-20T18:22:00+07:00",
  },
  {
    id: "fin-882914",
    referenceCode: "KQ-2026-882914",
    transactionId: "tx-882914",
    transactionCode: "VP-2026-882914",
    transactionTitle: "MacBook Pro 14 M3 Pro 18GB/512GB Space Black",
    type: "ESCROW_DEPOSIT",
    direction: "LOCKED",
    amountVnd: 34500000,
    feeVnd: 258750,
    netVnd: 34758750,
    usdcEquivalent: 1358.27,
    channel: "VIETQR_BANK",
    bankAccountMasked: "Techcombank •••• 4102",
    status: "LOCKED_IN_ESCROW",
    stellarTxHash:
      "4c1e7d92b5a8013f6e9d2c4b7a1f5e8d3c6b9a2e4f7d1c8b5a3e9f6d2c1b4a7e",
    createdAt: "2026-11-24T09:32:00+07:00",
  },
  {
    id: "fin-882910",
    referenceCode: "KQ-2026-882910",
    transactionId: "tx-882910",
    transactionCode: "VP-2026-882910",
    transactionTitle: "Ống kính Sony FE 24-70mm f/2.8 GM II chính hãng",
    type: "ESCROW_DEPOSIT",
    direction: "LOCKED",
    amountVnd: 39800000,
    feeVnd: 597000,
    netVnd: 40397000,
    usdcEquivalent: 1590.43,
    channel: "VIETQR_BANK",
    bankAccountMasked: "Techcombank •••• 4102",
    status: "LOCKED_IN_ESCROW",
    stellarTxHash:
      "7e2a1b3c4d5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef",
    createdAt: "2026-11-27T08:45:00+07:00",
  },
  {
    id: "fin-882875",
    referenceCode: "HT-2026-882875",
    transactionId: "tx-882875",
    transactionCode: "VP-2026-882875",
    transactionTitle: "Card đồ họa RTX 4070 Super ASUS Dual OC 12GB",
    type: "BUYER_REFUND",
    direction: "INFLOW",
    amountVnd: 16500000,
    feeVnd: 0,
    netVnd: 16500000,
    usdcEquivalent: 649.61,
    channel: "VIETQR_BANK",
    bankAccountMasked: "Techcombank •••• 4102",
    status: "RECONCILED",
    stellarTxHash:
      "3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d",
    createdAt: "2026-11-15T16:40:00+07:00",
  },
];

export const EXTENDED_FINANCE_RECEIPTS: EscrowReceiptRecord[] = [
  {
    id: "rec-882890",
    receiptNumber: "BN-2026-882890",
    ledgerId: "fin-882890",
    transactionId: "tx-882890",
    transactionCode: "VP-2026-882890",
    transactionTitle: "iPad Pro M4 11 inch Wi-Fi 256GB + Apple Pencil Pro",
    payerName: "Trần Lê Bảo Anh",
    payeeName: "Nguyễn Minh Tuấn (TechStore HN)",
    grossAmountVnd: 27900000,
    feeAmountVnd: 418500,
    netAmountVnd: 27481500,
    usdcEquivalent: 1098.43,
    bankRefCode: "FT263249018273",
    stellarTxHash:
      "8f1e2d3c4b5a69788796a5b4c3d2e1f09876543210fedcba0123456789abcdef",
    stellarContractId: MOCK_CONTRACT_ID,
    issuedAt: "2026-11-20T18:22:15+07:00",
    sha256Seal:
      "d4735e3a265e16eee03f59718b9b5d03019c07d8b6c51f90da3a666eec13ab35",
  },
  {
    id: "rec-882914",
    receiptNumber: "BN-2026-882914",
    ledgerId: "fin-882914",
    transactionId: "tx-882914",
    transactionCode: "VP-2026-882914",
    transactionTitle: "MacBook Pro 14 M3 Pro 18GB/512GB Space Black",
    payerName: "Trần Lê Bảo Anh",
    payeeName: "Tài khoản Ký quỹ VPay (Trung gian)",
    grossAmountVnd: 34500000,
    feeAmountVnd: 258750,
    netAmountVnd: 34758750,
    usdcEquivalent: 1358.27,
    bankRefCode: "FT263281192044",
    stellarTxHash:
      "4c1e7d92b5a8013f6e9d2c4b7a1f5e8d3c6b9a2e4f7d1c8b5a3e9f6d2c1b4a7e",
    stellarContractId: MOCK_CONTRACT_ID,
    issuedAt: "2026-11-24T09:32:08+07:00",
    sha256Seal:
      "4e07408562bedb8b60ce05c1decfe3ad16b72230967de01f640b7e4729b49fce",
  },
];

/* ---------------------------------------------------------------------------
 * Screens 41–46: Extended Arbitration Queue & Verdict History
 * ------------------------------------------------------------------------- */

export const EXTENDED_EXTRA_DISPUTES: DisputeCase[] = [
  {
    id: "dsp-4398",
    code: "KN-2026-4398",
    transactionId: "tx-882875",
    transactionCode: "VP-2026-882875",
    transactionTitle: "Card đồ họa RTX 4070 Super ASUS Dual OC 12GB",
    amountVnd: 16500000,
    reason: "ITEM_NOT_RECEIVED",
    reasonLabel: "Người bán quá hạn giao hàng 48h",
    status: "RESOLVED_BUYER_REFUND",
    openedBy: "BUYER",
    summary:
      "Đã quá 48 giờ từ khi nạp tiền ký quỹ nhưng người bán chưa bàn giao vận chuyển và không phản hồi tin nhắn.",
    requestedAction: "Hủy đơn và hoàn tiền 100%",
    requestedRefundVnd: 16500000,
    evidence: [],
    messages: [],
    responseDeadlineAt: "2026-11-15T12:00:00+07:00",
    createdAt: "2026-11-14T11:00:00+07:00",
    updatedAt: "2026-11-15T16:40:00+07:00",
  },
];

export const EXTENDED_ALL_DISPUTES: DisputeCase[] = [
  ...MOCK_DISPUTES,
  ...EXTENDED_EXTRA_DISPUTES,
];

export const EXTENDED_ARBITRATION_CASES: ArbitrationCase[] = [
  ...MOCK_ARBITRATION_CASES,
  {
    id: "arb-2026-041",
    caseNumber: "ARB-2026-041",
    disputeId: "dsp-4398",
    transactionId: "tx-882875",
    transactionCode: "VP-2026-882875",
    title: "Card đồ họa RTX 4070 Super — Quá hạn bàn giao vận đơn 48h",
    category: "Linh kiện PC & Gaming",
    amountVnd: 16500000,
    priority: "MEDIUM",
    slaRemainingHours: 0,
    assignedArbitrator: {
      id: "arb-01",
      name: "Lê Quang Vinh (Arbitrator #08)",
      badgeCode: "ARB-VN-008",
      stellarAddress: "GARB8V2N9P8M2X7V6B1C3K5L8Q2W9R4T7Y1N6M8P3K9A",
    },
    dispute: EXTENDED_EXTRA_DISPUTES[0],
    transaction: EXTENDED_EXTRA_TRANSACTIONS[1],
    aiEvidenceScore: {
      buyerConsistency: 99,
      sellerConsistency: 32,
      summaryNote:
        "Hệ thống xác nhận không có bản ghi mark_shipped nào sau 48h kể từ fund_escrow.",
    },
    verdict: {
      decision: "REFUND_BUYER",
      buyerSharePercent: 100,
      sellerSharePercent: 0,
      rationale:
        "Người bán vi phạm cam kết thời hạn giao hàng 48h. Thực thi hoàn tiền 100% cho người mua.",
      decidedAt: "2026-11-15T16:40:00+07:00",
      stellarTxHash:
        "3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d",
    },
  },
];

export const EXTENDED_ARBITRATION_HISTORY: ArbitrationHistoryEntry[] = [
  {
    id: "hist-1",
    caseNumber: "ARB-2026-041",
    disputeCode: "KN-2026-4398",
    transactionCode: "VP-2026-882875",
    title: "Card đồ họa RTX 4070 Super ASUS Dual OC 12GB",
    amountVnd: 16500000,
    decision: "REFUND_BUYER",
    buyerSharePercent: 100,
    sellerSharePercent: 0,
    arbitratorName: "Lê Quang Vinh (ARB-VN-008)",
    multiSigSignatures: ["ARB-VN-008", "ARB-VN-003"],
    stellarTxHash:
      "3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d",
    decidedAt: "2026-11-15T16:40:00+07:00",
  },
  {
    id: "hist-2",
    caseNumber: "ARB-2026-039",
    disputeCode: "KN-2026-4388",
    transactionCode: "VP-2026-882812",
    title: "Máy ảnh Fujifilm X-T5 Body Silver Chính hãng",
    amountVnd: 36000000,
    decision: "SPLIT_FUNDS",
    buyerSharePercent: 8,
    sellerSharePercent: 92,
    arbitratorName: "Nguyễn Thảo Vy (ARB-VN-003)",
    multiSigSignatures: ["ARB-VN-003", "ARB-VN-001"],
    stellarTxHash:
      "91a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f80",
    decidedAt: "2026-11-18T17:15:00+07:00",
  },
  {
    id: "hist-3",
    caseNumber: "ARB-2026-035",
    disputeCode: "KN-2026-4372",
    transactionCode: "VP-2026-882790",
    title: "Samsung Galaxy Z Fold6 512GB Xám Titan",
    amountVnd: 31200000,
    decision: "RELEASE_SELLER",
    buyerSharePercent: 0,
    sellerSharePercent: 100,
    arbitratorName: "Lê Quang Vinh (ARB-VN-008)",
    multiSigSignatures: ["ARB-VN-008", "ARB-VN-005"],
    stellarTxHash:
      "5566778899aabbccddeeff00112233445566778899aabbccddeeff0011223344",
    decidedAt: "2026-11-11T10:05:00+07:00",
  },
];

/* ---------------------------------------------------------------------------
 * Screens 49–58: Administration Portal Datasets
 * ------------------------------------------------------------------------- */

export const EXTENDED_ADMIN_METRICS: AdminSystemMetrics = {
  gmv30dVnd: 4820500000,
  totalLockedEscrowVnd: 684200000,
  activeTransactionsCount: 142,
  pendingReconciliationCount: 3,
  activeDisputesCount: 7,
  avgSettlementSeconds: 4.2,
  stellarRpcLatencyMs: 185,
  vietQrSuccessRate: 99.6,
};

export const EXTENDED_ADMIN_USERS: AdminUserRecord[] = [
  {
    id: "usr-seller-01",
    name: "Nguyễn Minh Tuấn (TechStore HN)",
    email: "tuan.techstore@vpay.vn",
    phoneMasked: "0912 *** 678",
    role: "SELLER",
    kycStatus: "VERIFIED",
    totalVolumeVnd: 1245000000,
    completedDeals: 48,
    disputeRatePercent: 2.1,
    joinedAt: "2026-01-12T08:00:00+07:00",
  },
  {
    id: "usr-buyer-01",
    name: "Trần Lê Bảo Anh",
    email: "baoanh.tran@vpay.vn",
    phoneMasked: "0988 *** 341",
    role: "BUYER",
    kycStatus: "VERIFIED",
    totalVolumeVnd: 146150000,
    completedDeals: 12,
    disputeRatePercent: 0,
    joinedAt: "2026-03-14T08:00:00+07:00",
  },
  {
    id: "usr-seller-03",
    name: "Đỗ Hoàng Long (MobileHub)",
    email: "long.mobilehub@vpay.vn",
    phoneMasked: "0977 *** 112",
    role: "SELLER",
    kycStatus: "VERIFIED",
    totalVolumeVnd: 498000000,
    completedDeals: 19,
    disputeRatePercent: 5.3,
    joinedAt: "2026-04-20T08:00:00+07:00",
  },
  {
    id: "usr-arb-01",
    name: "Lê Quang Vinh (ARB-VN-008)",
    email: "vinh.arbitrator@vpay.vn",
    phoneMasked: "0909 *** 808",
    role: "ARBITRATOR",
    kycStatus: "VERIFIED",
    totalVolumeVnd: 0,
    completedDeals: 64,
    disputeRatePercent: 0,
    joinedAt: "2025-11-05T08:00:00+07:00",
  },
  {
    id: "usr-buyer-09",
    name: "Phạm Gia Minh",
    email: "minh.pham@example.vn",
    phoneMasked: "0918 *** 502",
    role: "BUYER",
    kycStatus: "PENDING",
    totalVolumeVnd: 8500000,
    completedDeals: 1,
    disputeRatePercent: 0,
    joinedAt: "2026-11-25T16:30:00+07:00",
  },
];

export const EXTENDED_ADMIN_RECONCILIATIONS: AdminReconciliationItem[] = [
  {
    id: "rec-1",
    bankTxRef: "FT263310948120",
    transactionCode: "VP-2026-882910",
    bankName: "MB Bank",
    amountVnd: 40397000,
    usdcLocked: 1590.43,
    matchedStatus: "MATCHED",
    receivedAt: "2026-11-27T08:44:52+07:00",
    stellarTxHash:
      "7e2a1b3c4d5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef",
  },
  {
    id: "rec-2",
    bankTxRef: "FT263311024889",
    transactionCode: "VP-2026-882922",
    bankName: "Vietcombank",
    amountVnd: 3907750,
    usdcLocked: 153.85,
    matchedStatus: "PENDING_REVIEW",
    receivedAt: "2026-11-27T12:18:10+07:00",
  },
  {
    id: "rec-3",
    bankTxRef: "FT263309887411",
    transactionCode: "VP-2026-882901",
    bankName: "Techcombank",
    amountVnd: 12450000,
    usdcLocked: 490.16,
    matchedStatus: "MISMATCH",
    receivedAt: "2026-11-26T22:05:19+07:00",
  },
];

export const EXTENDED_ADMIN_SHIPPINGS: AdminShippingMonitorItem[] = [
  {
    id: "shp-1",
    carrier: "GHTK Express",
    trackingCode: "S192837465VN",
    transactionCode: "VP-2026-882914",
    routeLabel: "Hà Nội → TP. HCM",
    status: "DELIVERED",
    lastSyncAt: "2026-11-26T16:12:00+07:00",
    webhookHealthy: true,
  },
  {
    id: "shp-2",
    carrier: "Viettel Post",
    trackingCode: "VTP994827102",
    transactionCode: "VP-2026-882918",
    routeLabel: "Hà Nội → Đà Nẵng",
    status: "IN_TRANSIT",
    lastSyncAt: "2026-11-27T07:10:00+07:00",
    webhookHealthy: true,
  },
  {
    id: "shp-3",
    carrier: "GHN",
    trackingCode: "GHN-RET-992014",
    transactionCode: "VP-2026-882905",
    routeLabel: "TP. HCM (Hoàn trả)",
    status: "RETURN_IN_TRANSIT",
    lastSyncAt: "2026-11-27T10:05:00+07:00",
    webhookHealthy: true,
  },
  {
    id: "shp-4",
    carrier: "J&T Express",
    trackingCode: "JT847291003",
    transactionCode: "VP-2026-882899",
    routeLabel: "Cần Thơ → Hà Nội",
    status: "DELAY_ALERT",
    lastSyncAt: "2026-11-25T19:00:00+07:00",
    webhookHealthy: false,
  },
];

export const EXTENDED_ADMIN_ARBITRATORS: AdminArbitratorMember[] = [
  {
    id: "arb-01",
    name: "Lê Quang Vinh",
    badgeCode: "ARB-VN-008",
    specialty: "Thiết bị công nghệ & Điện tử",
    activeCases: 3,
    resolvedCases: 64,
    slaCompliancePercent: 98.4,
    stellarSignerAddress: "GARB8V2N9P8M2X7V6B1C3K5L8Q2W9R4T7Y1N6M8P3K9A",
    status: "ONLINE",
  },
  {
    id: "arb-02",
    name: "Nguyễn Thảo Vy",
    badgeCode: "ARB-VN-003",
    specialty: "Máy ảnh, Đồng hồ & Hàng hiệu",
    activeCases: 2,
    resolvedCases: 51,
    slaCompliancePercent: 96.1,
    stellarSignerAddress: "GARB3T9V8M2X7V6B1C3K5L8Q2W9R4T7Y1N6M8P3K9Z",
    status: "ONLINE",
  },
  {
    id: "arb-03",
    name: "Trần Đức Mạnh",
    badgeCode: "ARB-VN-005",
    specialty: "Tranh chấp hàng hoàn & Vận tải",
    activeCases: 2,
    resolvedCases: 39,
    slaCompliancePercent: 94.9,
    stellarSignerAddress: "GARB5D1M9P8M2X7V6B1C3K5L8Q2W9R4T7Y1N6M8P3K9W",
    status: "BUSY",
  },
];

export const EXTENDED_STELLAR_TELEMETRY: StellarContractTelemetry = {
  network: "TESTNET",
  contractId: MOCK_CONTRACT_ID,
  rpcEndpoint: "https://soroban-testnet.stellar.org",
  latestLedger: 1850248,
  escrowCountOnChain: 142,
  lockedUsdcReserve: 26937.01,
  relayerBalanceXlm: 4820.75,
  multiSigThreshold: "2 / 3 Trọng tài viên",
  recentEvents: [
    {
      id: "evt-1",
      method: "fund_escrow",
      ledger: 1850112,
      txHash:
        "7e2a1b3c4d5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef",
      status: "SUCCESS",
      timestamp: "2026-11-27T08:45:00+07:00",
    },
    {
      id: "evt-2",
      method: "mark_shipped",
      ledger: 1848900,
      txHash:
        "2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c",
      status: "SUCCESS",
      timestamp: "2026-11-26T14:25:00+07:00",
    },
    {
      id: "evt-3",
      method: "open_dispute",
      ledger: 1846200,
      txHash:
        "5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e",
      status: "SUCCESS",
      timestamp: "2026-11-25T15:10:00+07:00",
    },
  ],
};

export const EXTENDED_ADMIN_LOGS: AdminAuditLogEntry[] = [
  {
    id: "log-1",
    actor: "SYSTEM_RECONCILER",
    actorRole: "SYSTEM",
    action: "Đối soát VietQR tự động → Gọi fund_escrow()",
    target: "VP-2026-882910 (40.397.000 ₫)",
    severity: "INFO",
    ipAddress: "10.24.0.14",
    timestamp: "2026-11-27T08:45:01+07:00",
  },
  {
    id: "log-2",
    actor: "Lê Quang Vinh (ARB-VN-008)",
    actorRole: "ARBITRATOR",
    action: "Xác thực SHA-256 cho 3 tệp bằng chứng",
    target: "KN-2026-4401",
    severity: "INFO",
    ipAddress: "115.79.12.84",
    timestamp: "2026-11-26T09:15:00+07:00",
  },
  {
    id: "log-3",
    actor: "RISK_ENGINE",
    actorRole: "SYSTEM",
    action: "Cảnh báo sai lệch số tiền chuyển khoản VietQR",
    target: "FT263309887411 / VP-2026-882901",
    severity: "WARNING",
    ipAddress: "10.24.0.19",
    timestamp: "2026-11-26T22:05:21+07:00",
  },
  {
    id: "log-4",
    actor: "Admin Vận hành #01",
    actorRole: "ADMIN",
    action: "Kiểm tra kết nối Webhook J&T Express",
    target: "JT847291003",
    severity: "CRITICAL",
    ipAddress: "172.16.4.2",
    timestamp: "2026-11-27T11:50:00+07:00",
  },
];

export const EXTENDED_ADMIN_CONFIG: AdminSystemConfig = {
  defaultInspectionHours: 72,
  platformFeePercent: 1.5,
  minFeeVnd: 15000,
  vietQrExpiryMinutes: 1440,
  arbitrationSlaHours: 24,
  autoReleaseOnExpiry: true,
  maintenanceMode: false,
};
