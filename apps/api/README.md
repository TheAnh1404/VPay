# Backend VPay Testnet

Next.js phục vụ API tại `/api/v1`. API và worker chạy với Node.js 24 và dùng chung file SQLite. Bảng điều khoản, lần chấp nhận, chứng cứ và lịch sử sự kiện lưu theo kiểu thêm bản ghi. Các khung NestJS/Prisma cũ trong `src` và `prisma` là bản thiết kế ban đầu, nằm ngoài entry point chạy/build hiện tại.

## Xác thực và phân quyền

Tạo tài khoản thử nghiệm qua `POST /auth/register` với `name`, `email`, `password` hoặc đăng nhập qua `POST /auth/login` với `email`, `password`. API lưu mật khẩu dưới dạng hash scrypt với salt riêng và giới hạn số lần thử theo email. Phiên đăng nhập email dùng cookie HttpOnly SameSite=Strict, có cờ Secure trên HTTPS. `GET /me` trả `address: null` cùng danh sách `wallets` của tài khoản. Bản thử nghiệm chưa gửi email xác minh hoặc đặt lại mật khẩu.

1. Gọi `POST /auth/wallet/challenge` với `{"address":"G…"}` khi người dùng chọn ví cho giao dịch. Dùng `POST /auth/challenge` cho tài khoản ví cũ và cổng vận hành.
2. Cho Varial ký nguyên văn `message` bằng `signMessage`. Challenge chứa origin, địa chỉ, nonce ngẫu nhiên và hạn 5 phút.
3. Gọi `POST /auth/wallet/verify` với `id`, `signature`. API xác minh chữ ký SEP-53, lưu ví đã xác nhận vào `account_wallets` và giữ nguyên phiên email. `POST /auth/verify` cấp phiên đăng nhập trực tiếp bằng ví.
4. `GET /me` trả hồ sơ hiện tại. `POST /me` cập nhật `name`. `POST /auth/logout` đóng phiên hiện tại. `POST /auth/logout-all` đóng các phiên dùng cùng phương thức đăng nhập và yêu cầu xác thực trong vòng 10 phút.

Một tài khoản email có thể xác nhận nhiều ví. Mỗi ví thuộc một tài khoản email. Các ví liên kết từ phiên bản trước được đưa vào `account_wallets` khi database khởi tạo. Gửi `walletAddress` khi tạo giao dịch, giữ chỗ hoặc ký trustline từ phiên email. `GET /wallet?address=G…` đọc số dư của ví đã xác nhận. Bảng điều khiển, danh sách giao dịch và lịch sử tài chính tổng hợp theo tài khoản. Các thao tác ký dùng địa chỉ đã ghi trên đơn. API quản trị và phân xử yêu cầu phiên đăng nhập trực tiếp bằng ví.

Các POST nghiệp vụ nhận JSON. Lỗi trả `{ "error": "…" }`; 401 yêu cầu đăng nhập, 403 sai quyền, 409 xung đột trạng thái, 503 dịch vụ phụ thuộc chưa sẵn sàng. API không ghi private key hoặc signed envelope vào response theo dõi.

## Giao dịch

| Endpoint | Dữ liệu / kết quả |
| --- | --- |
| GET `/health`, `/policy` | Tình trạng DB, nhãn mô phỏng và chính sách Testnet hiện hành. |
| POST `/transactions` | `requestId,title,description,quantity,condition,commitments,returnTerms,amount`. Có thể đặt `inspection,ship_window` theo giây. Amount là chuỗi stroop. Cùng requestId và payload trả cùng lời mời cho Seller. |
| GET `/invites/{token}` | Preview công khai gồm thông tin cơ bản. |
| GET `/invites/{token}/terms` | Người đã đăng nhập xem điều khoản trước khi tham gia. |
| POST `/invites/{token}/accept` | `version,hash`. SQLite khóa thao tác ghi để chỉ một Buyer giữ chỗ. |
| GET `/transactions` | Danh sách của mình. Lọc `role=buying\|selling`, `phase,id,from,to,limit,offset`. Dùng `cases=1` cho giao dịch đang hoặc từng có tranh chấp. Thời gian là giây Unix. |
| GET `/transactions/{id}` | Điều khoản, chấp nhận, vai trò, deadline, vận đơn, chứng cứ, lịch sử, lệnh đang xử lý và biên nhận ledger. |
| POST `/transactions/{id}/terms` | Seller gửi bộ điều khoản mới cùng version hiện tại. Buyer phải chấp nhận lại. |
| POST `/transactions/{id}/invite`, `/leave`, `/cancel` | Làm mới/thu hồi mã cũ, Buyer rời hoặc Seller hủy trước ký quỹ. |
| POST `/transactions/{id}/prepare` | Đầu vào bên dưới. API tạo lệnh theo tài khoản và trạng thái, mô phỏng RPC, lưu intent rồi trả XDR để ví ký. |
| POST `/transactions/{id}/submit` | `hash,signedXdr`. Kiểm tra đúng hash, ví nguồn và chữ ký. Lưu envelope trước khi gửi RPC. |
| POST `/transactions/{id}/reconcile` | Đối chiếu hash đã lưu và persistent entry của chính escrow. Trả chi tiết mới nhất. |
| POST `/transactions/{id}/shipment` | `leg,tracking` với leg là `outbound` hoặc `return`. Phản hồi có mã binding riêng của kiện. |
| POST `/transactions/{id}/evidence` | `name,type,base64`. PNG, JPEG, PDF, WebM, tối đa 5 MiB mỗi tệp và 32 tệp mỗi bên. Đính kèm sản phẩm trước funded dành cho Seller. |
| GET `/transactions/{id}/evidence/{fileId}` | Tải attachment sau kiểm tra quyền và SHA-256. |
| POST `/transactions/{id}/notes` | `kind,content`. Hai bên dùng Response. Resolver có AcceptAssignment, DeclineAssignment, EvidenceRequest (thêm due và target bằng buyer hoặc seller), InternalNote và DraftDecision. |
| GET `/dashboard`, `/wallet`, `/wallet/history`, `/notifications`, `/cases` | Số dư XLM từ Horizon, stroop khóa/dự kiến nhận; nhật ký thông báo theo giao dịch; danh sách hồ sơ của Resolver. |

### Lệnh ví

| action | Trường bổ sung |
| --- | --- |
| fund | version, hash của điều khoản đã chấp nhận |
| request_cancel | Buyer yêu cầu xác minh trước bàn giao |
| release | confirm=true, bên nhận chấp nhận quyết toán sớm |
| dispute | reason, request |
| assign | resolver là địa chỉ có quyền và độc lập với các bên |
| decide | revision, rationale, buyerShare (chuỗi stroop), needsReturn (boolean) |

Mỗi lần prepare cấp XDR có time bound ngắn. Với fund, coordinator chỉ ký auth entry cho đúng contract, hàm, ID và offer của Buyer. Varial ký transaction từ tài khoản Buyer. Tài sản, người nhận và số tiền xuất phát từ snapshot đã chấp nhận. Khi timeout, theo dõi intent hiện có bằng hash. Worker gửi lại cùng envelope trong thời hạn và truy vấn receipt. Lệnh có hash mới chỉ được chuẩn bị sau khi lệnh cũ hết hiệu lực/đã xử lý theo trạng thái.

Trạng thái Processing giữ chỗ ngay cả khi đồng hồ local đã hết hạn. Worker kiểm tra thời điểm đóng ledger sau hạn offer, đọc persistent entry rồi mô phỏng hàm exists để xác nhận escrow vắng mặt. Yêu cầu phục hồi entry hoặc lỗi mô phỏng giữ nguyên chỗ. Mất lịch sử RPC hoặc entry đã archive tạo hồ sơ phục hồi. Khi tìm thấy escrow, backend kiểm tra lại Buyer, Seller, số tiền, hash điều khoản và các thời hạn rồi chỉ áp dụng revision mới hơn.

## Vận hành

| Endpoint | Quyền và nội dung |
| --- | --- |
| GET `/admin/dashboard`, `/admin/transactions`, `/admin/users` | Số lượng theo trạng thái, giao dịch và tài khoản. |
| POST `/admin/users` | `address,permission,enabled,reason`. Permission là `resolver` hoặc `account`. Chuyển hồ sơ đang xử lý và đối soát lệnh phân công trước khi thu hồi. |
| POST `/admin/policy` | Tạo phiên bản mới. Các khóa cấu hình là inspection, ship_window, return_window, reserve, invite, review. |
| GET `/admin/audit`, `/admin/alerts` | Nhật ký và hàng chờ ngoại lệ, chủ xử lý và hạn. |
| POST `/admin/alerts` | `deal,revision,kind,reason` ghi nhận leo thang cho Admin. Quyết toán tiếp tục cần điều kiện hợp lệ của contract. |
| POST `/worker/tick` | Chạy một batch bằng Bearer VPAY_WORKER_SECRET. Có thể dùng cron thay cho tiến trình worker. |
| POST `/logistics/webhook` | Adapter mô phỏng ký HMAC-SHA256. Chữ ký gắn timestamp và toàn bộ trường của sự kiện. |

## Demo một giao dịch

1. Khởi động API, worker, web và mở `/app/dashboard`. Seller đăng nhập, tạo giao dịch. Buyer mở link mời, xem điều khoản, đăng nhập và giữ chỗ.
2. Buyer ký nạp. Theo dõi đến Funded rồi Seller khai mã vận đơn. Trong thư mục `apps/api`, chạy hai lệnh bên dưới với ID thật. Đợi Shipped trước khi mô phỏng Delivered nếu muốn xem từng bước.
3. Xem deadline trên trang. Buyer có thể xác nhận sớm hoặc chờ worker gọi release. Để kiểm tra hết hạn trong demo, điều chỉnh inspection cho một giao dịch thử qua API.
4. Thử nhánh tranh chấp với giao dịch mới. Buyer gửi reason/request, ký và chờ Disputed. Hai bên nộp tệp. Resolver đăng nhập một lần để tạo tài khoản. Admin gọi quản lý quyền, ký assign. Resolver ký decide. Với needsReturn=true, Buyer khai vận đơn hoàn. Chạy adapter với leg return. Seller xác nhận, chờ hết thời gian kiểm tra hoặc mở khiếu nại hàng hoàn.

```powershell
node simulate-carrier.mjs DEAL_ID outbound Accepted
node simulate-carrier.mjs DEAL_ID outbound Delivered
```

Các sự kiện hỗ trợ gồm Accepted, InTransit, Delivered, Failed, Lost, Conflict và NoHandover. Script nhận thêm timestamp và event ID tùy chọn để thử dữ liệu sai thứ tự/trùng. Webhook kiểm tra tham chiếu giao dịch, chiều, tracking, binding và hai địa chỉ. Failed được đưa vào hàng chờ xác minh. Lost và Conflict có thể mở phân xử qua coordinator. Với hủy sau funded, NoHandover là xác nhận có thẩm quyền của adapter demo; các dữ liệu bàn giao mâu thuẫn chuyển cho người xử lý.

Theo dõi cảnh báo bằng tài khoản Admin. Khi RPC hoặc DB lệch, dùng reconcile và ledger receipt. Sau khi đã áp dụng quyết định yêu cầu hàng hoàn, cần bằng chứng mới và revision mới để tái phân xử. Khi khôi phục DB từ backup, đối chiếu lại mọi giao dịch hoạt động với đúng contract trước khi chạy worker.

## Build backend

Dùng `npm run build:api` cho môi trường Node.js thông thường. Trong môi trường Windows hạn chế tạo tiến trình con, backend chỉ có route động nên có thể dùng hai pha compile và generate-env do Next.js cung cấp.

```powershell
$env:VPAY_BUILD_THREADS = '1'
npm run build:phased --workspace=apps/api
npm start --workspace=apps/api
```

## Kiểm thử

`npm run test:api` từ thư mục gốc dùng SQLite trên file tạm, khóa Ed25519 sinh lúc chạy, vector SEP-53 và RPC adapter kiểm thử. Bài cạnh tranh Buyer dùng hai worker thread, mỗi bên có kết nối DB riêng. Chạy `cargo test --workspace` từ thư mục contracts để kiểm tra chuyển token thật trong môi trường thực thi Soroban testutils. Đợt nghiệm thu Testnet có runner trong `contracts/tests/testnet.mjs`. Khởi động API và worker đã cấu hình, rồi từ thư mục gốc chọn một kịch bản.

```powershell
npm run smoke:testnet --workspace=apps/api -- release
npm run smoke:testnet --workspace=apps/api -- expiry
npm run smoke:testnet --workspace=apps/api -- cancel
```

Runner tạo ví thử nghiệm tạm thời qua Friendbot, ký challenge và XDR trong tiến trình client, gọi API qua HTTP, gửi sự kiện hãng mô phỏng và chờ xác nhận ledger. Nó kiểm tra contract ID, hàm, escrow ID, số tiền nạp, kết quả phân bổ và số dư Seller ở các nhánh Seller không trả phí mạng. Mỗi lần chạy tạo một giao dịch mới với 1 XLM Testnet.

Các chế độ `split`, `refund`, `return`, `return-dispute` dùng thêm biến môi trường **chỉ cho tiến trình chạy test** `VPAY_SMOKE_ADMIN_SECRET`, trùng ví Admin của deployment Testnet dùng để nghiệm thu. Các chế độ này tự tạo một Resolver thử, đăng ký quyền, ký phân công và quyết định. Runner in mã escrow và transaction hash để đối chiếu. Kiểm tra popup và tương tác của extension Varial thật qua trang chi tiết giao dịch dưới `/app/transactions`.
