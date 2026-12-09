# VPay · Stellar Testnet

VPay quản lý giao dịch hàng vật lý giữa hai bên. Người bán tạo điều khoản, người mua chấp nhận một phiên bản rồi ký quỹ trên Stellar Testnet bằng Varial. Khi hợp đồng USDC được kích hoạt, giao dịch có thể niêm yết VND và khóa số USDC theo báo giá. API và worker đối chiếu sổ cái để cập nhật thanh toán, hậu kiểm, khiếu nại, trả hàng và quyết toán.

| Thành phần | Nơi triển khai |
| --- | --- |
| Backend Next.js App Router, Node.js 24, SQLite WAL | `apps/api/app/api/v1`, `apps/api/lib` |
| Worker đối soát và lịch giải ngân | `apps/api/worker.mjs` |
| Contract Soroban Rust và test với Stellar Asset Contract | `contracts/escrow` |
| Giao diện Testnet | `apps/web/src/components/live`, các trang `/join`, `/app`, `/arbitration` và `/admin` |

## Chạy local

Cài Node.js 24 trở lên. Từ thư mục gốc dùng PowerShell.

```powershell
npm ci
Copy-Item apps/api/.env.example apps/api/.env.local
npm run test:api
npm run typecheck:web
```

Trên Windows, nếu môi trường chặn tiến trình con của Next.js với lỗi `spawn EPERM`, dùng chế độ build hai pha cho web.

```powershell
$env:VPAY_BUILD_THREADS = '1'
npm run build:phased --workspace=apps/web
```

Điền cấu hình Testnet sau khi triển khai contract theo hướng dẫn. Chạy toàn bộ API (`4000`), worker và web (`3000`) chỉ với một lệnh từ thư mục gốc (log gắn nhãn `[api]`, `[worker]`, `[web]`, nhấn `Ctrl+C` để dừng sạch cả cây tiến trình).

```powershell
npm run dev:all
```

Hoặc chạy riêng ba tiến trình trong ba terminal từ thư mục gốc nếu cần tách log:

```powershell
npm run dev:api
npm run worker:api
npm run dev:web
```

Mở `http://localhost:3000`. Tạo tài khoản tại `/register` và đăng nhập bằng email, mật khẩu để xem bảng điều khiển, lịch sử và lời mời. Người bán vào `/app/transactions/new`, nhập thông tin và chọn ví nhận tiền trong Varial ở bước cuối trước khi gửi liên kết `/join/<token>`. Người mua đọc điều khoản, chọn ví khi giữ chỗ rồi dùng ví đó để ký quỹ. Hai bên dùng ví Stellar Testnet riêng. Lời mời cũ `/testnet?invite=<token>` vẫn mở đúng điều khoản. Quản trị viên phân công tại `/admin/arbitration`. Người phân xử xem hồ sơ tại `/arbitration/cases`.

API ở `http://localhost:4000/api/v1`. Web proxy cùng origin để dùng cookie HttpOnly. Chạy API và worker trên một máy với cùng file SQLite trên volume bền vững. Sao lưu nhất quán bằng cơ chế backup của SQLite. Bản demo hỗ trợ một worker, một coordinator và một Admin. Cấp quyền Resolver cho tài khoản đã đăng nhập qua API quản trị.

## Lựa chọn triển khai P0

| Quyết định demo | Giá trị |
| --- | --- |
| Tài sản và phí | XLM hoặc Circle USDC tùy cấu hình contract Testnet. Với giá VND, người mua xem tỷ giá, chênh lệch và số USDC trước khi ký. Phí nền tảng bằng 0. Ví nguồn trả phí mạng bằng XLM. |
| Giữ chỗ | Mặc định 15 phút, lời mời 7 ngày. Khi đã cấp quyền nạp, worker chỉ nhả Buyer sau khi đối soát Stellar. |
| Giao nhận | Mặc định mô phỏng. Có thể cấu hình cầu nối HTTPS tới hãng vận chuyển để đăng ký vận đơn và nhận sự kiện đã xác minh. Hạn gửi mặc định 3 ngày. |
| Hậu kiểm | Mặc định 72 giờ từ thời điểm giao được xác minh. Ledger chứa lệnh khiếu nại phải đóng trước hạn. Từ đúng hạn trở đi contract cho phép quyết toán theo thời gian. |
| Phân xử | Admin phân công một ví Resolver cho từng hồ sơ. Resolver ký kết luận với mã escrow và revision hiện hành. Buyer và Seller là các địa chỉ nhận duy nhất. |
| Hoàn có điều kiện | Nếu cần hoàn hàng, kết luận chốt số tiền dự kiến và bắt đầu hạn mặc định 7 ngày để giao hoàn. Seller kiểm tra trong cùng khoảng hậu kiểm ghi ở điều khoản. Khiếu nại hàng hoàn mở lại phân xử. |
| Quá hạn | SLA rà soát mặc định 48 giờ. Worker tạo ngoại lệ có chủ xử lý và hạn tiếp theo. Hàng hoàn quá hạn chuyển sang tái phân xử. |
| Tài khoản | Một tài khoản email dùng cho cả hai vai trò và có thể chọn ví khác nhau cho từng đơn. Lịch sử hiển thị các đơn của mọi ví đã xác nhận. Xác minh email và đặt lại mật khẩu hoạt động khi cấu hình cầu nối gửi email và chạy worker. Tài khoản ví cũ vẫn truy cập qua trang khôi phục ví. |
| P1 và P2 | Social login, ví nhúng, hội đồng nhiều thành viên, hãng vận chuyển thực, Anchor và thanh toán VND thuộc các giai đoạn tiếp theo. |

Các thời hạn ngoài 72 giờ và mô hình quyền là giả định để chạy thử DEC-01, DEC-03 đến DEC-10. Admin có thể tạo phiên bản chính sách cho điều khoản mới. Mỗi lần chỉnh giao dịch trước thanh toán tạo phiên bản và yêu cầu chấp nhận lại.

## Chạy bằng Docker Compose

Hệ thống hỗ trợ chạy đầy đủ `postgres`, `api` (port `4000`), `worker` (đối soát nền) và `web` (port `3000`, proxy `/api/v1/*` nội bộ tới `http://api:4000` qua `VPAY_API_ORIGIN`) bằng image multi-stage non-root:

```powershell
# Chế độ mặc định dùng PostgreSQL (khuyến nghị khi tách container api và worker)
docker compose up --build -d

# Kiểm tra trạng thái và healthcheck các container
docker compose ps
```

Để bật giao dịch Testnet thực trong container, tạo file `.env` ở thư mục gốc (hoặc truyền biến môi trường) với các giá trị từ [apps/api/.env.example](apps/api/.env.example) như `VPAY_ADMIN_ADDRESS`, `VPAY_COORDINATOR_SECRET`, `SOROBAN_ESCROW_CONTRACT_ID_USDC`, `VPAY_QUOTE_SECRET`, `VPAY_LOGISTICS_SECRET`, `VPAY_WORKER_SECRET` (không commit file `.env`).

Nếu muốn chạy **SQLite dùng chung** giữa `api` và `worker` (không khởi chạy `postgres`), đặt `DATABASE_URL=""` và mount chung volume `/data` (`/data/vpay.sqlite`):

```powershell
$env:DATABASE_URL = ""
docker compose up --build -d --no-deps api worker web
```

## CI/CD (GitHub Actions)

- **[ci.yml](.github/workflows/ci.yml)**: Chạy trên mỗi `push` / `pull_request` vào `main` (`test:api`, `build:api`, kiểm tra cú pháp script Node, `typecheck:web`, `lint:web`, `build:web`, `docker compose config -q` và build kiểm chứng cả hai Dockerfile).
- **[soroban-contracts.yml](.github/workflows/soroban-contracts.yml)**: Chạy unit test Soroban (`cargo test --workspace --locked`), build `vpay_escrow.wasm` (`wasm32v1-none --release --locked`) và upload artifact `vpay-escrow-wasm`.
- **[cd-testnet.yml](.github/workflows/cd-testnet.yml)**: Workflow `workflow_dispatch` dùng GitHub Environment `testnet` để chạy preflight (`--check`), triển khai `vpay_escrow.wasm` lên Stellar Testnet (`deploy:usdc:testnet`), và tùy chọn chạy `smoke:testnet` theo kịch bản (`release`, `vnd-quoted`, `expiry`, `cancel`, `split`, `refund`, `return`, `return-dispute`).
  - Secrets tối thiểu trong Environment `testnet`: `VPAY_ADMIN_ADDRESS`, `VPAY_COORDINATOR_SECRET`, `VPAY_TESTNET_DEPLOYER_SECRET` (khi `dry_run=false`), và tùy chọn `SOROBAN_ESCROW_CONTRACT_ID_USDC`, `VPAY_LOGISTICS_SECRET`, `VPAY_WORKER_SECRET`, `VPAY_QUOTE_SECRET`, `VPAY_SMOKE_ADMIN_SECRET`, `VPAY_TESTNET_USDC_DISTRIBUTOR_SECRET`, `DATABASE_URL`.

## Tài liệu triển khai

- [Build, triển khai và vận hành contract](contracts/README.md)
- [API, mô phỏng hãng vận chuyển và đối soát](apps/api/README.md)
- Stellar công bố Freighter đổi tên thành Varial và hướng dẫn tích hợp SDK. [Thông báo của Stellar](https://stellar.org/blog/foundation-news/freighter-is-now-varial) · [SDK Varial](https://github.com/stellar/freighter-developer-docs/blob/main/extension/installation.md)
- Backend kiểm tra chữ ký đăng nhập theo SEP-53. [Đặc tả SEP-53](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md)
- Worker truy vấn biên nhận theo hash và giá trị contract data theo ledger. [getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) · [getLedgerEntries](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgerEntries)
- API dùng Route Handlers trong App Router. [Tài liệu Next.js](https://nextjs.org/docs/app/getting-started/route-handlers)
