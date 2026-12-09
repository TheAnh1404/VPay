# Backend VPay Testnet

Next.js phục vụ API tại `/api/v1`. API và worker chạy với Node.js 24 và dùng chung file SQLite. Bảng điều khoản, lần chấp nhận, chứng cứ và lịch sử sự kiện lưu theo kiểu thêm bản ghi.

## Xác thực và phân quyền

Tạo tài khoản thử nghiệm qua `POST /auth/register` với `name`, `email`, `password` hoặc đăng nhập qua `POST /auth/login` với `email`, `password`. API lưu mật khẩu dưới dạng hash scrypt với salt riêng và giới hạn số lần thử theo email. Phiên đăng nhập email dùng cookie HttpOnly SameSite=Strict, có cờ Secure trên HTTPS. `GET /me` trả `address: null`, danh sách `wallets`, `emailVerified` và `emailDeliveryEnabled` của tài khoản email.

1. Gọi `POST /auth/wallet/challenge` với `{"address":"G…"}` khi người dùng chọn ví cho giao dịch. Dùng `POST /auth/challenge` cho tài khoản ví cũ và cổng vận hành.
2. Cho Varial ký nguyên văn `message` bằng `signMessage`. Challenge chứa origin, địa chỉ, nonce ngẫu nhiên và hạn 5 phút.
3. Gọi `POST /auth/wallet/verify` với `id`, `signature`. API xác minh chữ ký SEP-53, lưu ví đã xác nhận vào `account_wallets` và giữ nguyên phiên email. `POST /auth/verify` cấp phiên đăng nhập trực tiếp bằng ví.
4. `GET /me` trả hồ sơ hiện tại. `POST /me` cập nhật `name`. `POST /auth/logout` đóng phiên hiện tại. `POST /auth/logout-all` đóng các phiên dùng cùng phương thức đăng nhập và yêu cầu xác thực trong vòng 10 phút.

Một tài khoản email có thể xác nhận nhiều ví. Mỗi ví thuộc một tài khoản email. Các ví liên kết từ phiên bản trước được đưa vào `account_wallets` khi database khởi tạo. Gửi `walletAddress` khi tạo giao dịch, giữ chỗ hoặc ký trustline từ phiên email. `GET /wallet?address=G…` đọc số dư của ví đã xác nhận. Bảng điều khiển, danh sách giao dịch và lịch sử tài chính tổng hợp theo tài khoản. Các thao tác ký dùng địa chỉ đã ghi trên đơn. API quản trị và phân xử yêu cầu phiên đăng nhập trực tiếp bằng ví.

Các POST nghiệp vụ nhận JSON. Lỗi trả `{ "error": "…" }`; 401 yêu cầu đăng nhập, 403 sai quyền, 409 xung đột trạng thái, 503 dịch vụ phụ thuộc chưa sẵn sàng. API không ghi private key hoặc signed envelope vào response theo dõi.

### Cấu hình email tài khoản

Đặt `VPAY_MAIL_RELAY_URL` thành URL HTTPS của dịch vụ gửi mail, `VPAY_MAIL_RELAY_TOKEN` và `VPAY_EMAIL_TOKEN_SECRET` thành hai bí mật riêng dài tối thiểu 32 ký tự, rồi chạy API và worker. Relay nhận POST JSON `{to,subject,text}` với Bearer token và `Idempotency-Key`. Trả 2xx sau khi đã nhận trách nhiệm gửi và dùng khóa này để loại trùng. `VPAY_ORIGIN` phải trỏ tới địa chỉ web mà người dùng mở được.

Worker gửi thư xác minh sau đăng ký và thử gửi lại nếu relay lỗi. Người dùng có thể yêu cầu gửi lại qua `POST /auth/email/request`. `POST /auth/password/request` nhận email và phản hồi chung dù có tài khoản tương ứng hay không. Link chứa mã dùng một lần trong fragment của URL. Link xác minh có hạn 24 giờ và link đặt lại mật khẩu có hạn 30 phút. Đặt mật khẩu mới đóng các phiên email cũ của tài khoản. Xác minh email được ghi nhận trong hồ sơ và hoạt động độc lập với bước xác minh quyền sở hữu ví.

`GET/POST /notification-preferences` đọc hoặc lưu hai tùy chọn `updates` và `deadlines`. Email nghiệp vụ cần địa chỉ đã xác minh và người dùng chủ động bật. Worker gửi qua cùng relay, dùng mã gửi cố định khi thử lại, bỏ các nhắc hạn đã lỗi thời và giữ thông báo trong ứng dụng cho cả người tắt email.

## Giao dịch

Tài khoản email mới gửi thêm `acceptPolicy: true` trong yêu cầu đăng ký. API lưu phiên bản chính sách và thời điểm chấp nhận. `POST /auth/password/change` nhận `currentPassword` và `password`, cấp phiên mới và thu hồi các phiên email cũ. `POST /auth/email/change` gửi liên kết dùng một lần đến email mới. Sau khi xác nhận, hệ thống chuyển địa chỉ đăng nhập và thu hồi các phiên cũ.

### Xác minh danh tính qua đối tác

Đặt `VPAY_IDENTITY_RELAY_URL` thành endpoint HTTPS phía máy chủ, `VPAY_IDENTITY_RELAY_TOKEN` thành bí mật từ 32 ký tự và `VPAY_IDENTITY_HOSTED_ORIGIN` thành origin HTTPS của trang người dùng nộp giấy tờ. Đối tác nhận POST JSON với Bearer token và các trường `action`, `reference` và `subject`. Yêu cầu `start` có thêm `returnUrl`. Đối tác mở lại cùng hồ sơ khi nhận cùng `reference` và trả `{reference,url}`. Yêu cầu `status` trả `{reference,status}` với một trong các giá trị `PENDING`, `VERIFIED`, `REJECTED`. VPay lưu tham chiếu và kết quả, còn đối tác tiếp nhận giấy tờ trên trang của họ.

Người dùng bắt đầu hoặc xem kết quả tại Cài đặt. Admin theo dõi kết quả tại Quản lý tài khoản. Tính năng cần đối tác thực tế để xác nhận danh tính.

### Các thao tác bổ sung

- `POST /transactions/{id}/return-delivery` nhận tên, địa chỉ và số điện thoại nhận hàng hoàn từ Seller. Order chỉ trả thông tin này cho các bên giao dịch. Seller sửa được đến khi Buyer khai báo vận đơn hoàn hoặc hết hạn trả hàng.
- `POST /transactions/{id}/notes` với `kind: "CancelResponse"`, `content` và `handover` ghi phản hồi của Seller trong `CancelPending`. Việc xác minh bàn giao vẫn dựa trên dữ liệu hãng vận chuyển.
- `POST /invites/{token}/terms-request` nhận `content` và `version`, thông báo Seller và giữ nguyên quyền tham gia.
- Khi đổi link qua `POST /transactions/{id}/invite`, Seller có thể gửi thêm `targetEmail`. Lời mời giới hạn yêu cầu người mua đăng nhập bằng tài khoản đã xác minh email đó. Seller tự chia sẻ link.
- Khi Seller tải tệp với `purpose: "product"` trước ký quỹ, chỉ người đã đăng nhập và có lời mời hợp lệ được tải qua `/invites/{token}/products/{fileId}`.
- `GET/POST /support` cho phép gửi và xem yêu cầu hỗ trợ của tài khoản. Admin xem tại `GET /admin/support` và cập nhật tiến độ qua `POST /admin/support/{id}`.
- `POST /admin/alerts` với `action: "close"` ghi kết quả xử lý sau khi Admin đã tiếp nhận một ngoại lệ vận chuyển hoặc quá hạn bổ sung chứng cứ. Cảnh báo tài chính tiếp tục đóng theo kết quả đối soát.
- Lệnh ví `claim` dành cho bên nhận khoản chờ từ Soroban. Backend đối soát `unclaimed` theo ledger sau quyết toán và chỉ tính vào số đã trả khi tiền được xác nhận đã vào ví.
- `GET /seller/report` và `GET /admin/report` nhận khoảng `from`, `to` theo ngày tạo đơn tính bằng giây Unix. Báo cáo Seller gộp các ví thuộc tài khoản. Hai báo cáo tách tài sản theo đơn vị và issuer, tính thời gian đến quyết toán trên những đơn có đủ mốc ledger, và phân biệt khoản đã vào ví với khoản chờ nhận hoặc chờ đối soát.
- `GET /admin/accounts` liệt kê tài khoản email. `POST /admin/accounts/{id}` nhận `restricted` và `reason` để hạn chế tạo đơn, giữ chỗ và chuẩn bị lệnh ký quỹ mới. Hạn chế áp dụng cả khi đăng nhập trực tiếp bằng ví đã liên kết. Các thao tác tranh chấp, hậu kiểm và nhận tiền trên giao dịch hiện có vẫn theo quyền của các bên.

### Thỏa thuận trong hồ sơ tranh chấp

Bật `VPAY_MUTUAL_SETTLEMENT=1` sau khi thống nhất chính sách vận hành. `POST /transactions/{id}/settlement-proposals` tạo phương án với `revision`, `buyerShare`, `needsReturn`, `rationale` và tùy chọn `returnFeePayer` bằng `buyer` hoặc `seller`. Hai bên có thể xem lịch sử. Bên còn lại dùng `POST /transactions/{id}/settlement-proposals/{proposalId}` với `action: "accept"` hoặc `"decline"`. Bên đề xuất có thể gửi `"withdraw"` khi còn chờ phản hồi.

Resolver được phân công có thể đưa `proposalId` vào lệnh `decide`. API kiểm tra phương án đã được chấp nhận trên đúng phiên bản hồ sơ, số tiền, điều kiện trả hàng và bên chịu phí. Trường `returnFeePayer` được ràng buộc vào mã băm kết luận khi có chỉ định. Phí gửi hàng hoàn do hai bên thực hiện theo kết luận ngoài khoản ký quỹ.

| Endpoint | Dữ liệu / kết quả |
| --- | --- |
| GET `/health`, `/policy` | Tình trạng DB, nhãn mô phỏng và chính sách Testnet hiện hành. |
| POST `/transactions` | `requestId,title,description,quantity,condition,commitments,returnTerms,amount`. Có thể đặt `inspection,ship_window` theo giây. Amount là chuỗi stroop. Cùng requestId và payload trả cùng lời mời cho Seller. |
| GET `/invites/{token}` | Preview công khai gồm thông tin cơ bản. |
| POST `/invites/{token}/opened` | Ghi lần mở đầu tiên theo đơn để đo luồng pilot. Bỏ qua lượt mở từ tài khoản người bán đang đăng nhập. |
| GET `/invites/{token}/terms` | Người đã đăng nhập xem điều khoản trước khi tham gia. |
| POST `/invites/{token}/accept` | `version,hash`. SQLite khóa thao tác ghi để chỉ một Buyer giữ chỗ. |
| GET `/transactions` | Danh sách của mình. Lọc `role=buying\|selling`, `phase,id,from,to,limit,offset`. Dùng `cases=1` cho giao dịch đang hoặc từng có tranh chấp. Thời gian là giây Unix. |
| GET `/transactions/{id}` | Điều khoản, chấp nhận, vai trò, deadline, vận đơn, chứng cứ, lịch sử, lệnh đang xử lý và biên nhận ledger. |
| POST `/transactions/{id}/terms` | Seller gửi bộ điều khoản mới cùng version hiện tại. Buyer phải chấp nhận lại. |
| POST `/transactions/{id}/invite`, `/leave`, `/cancel` | Làm mới/thu hồi mã cũ, Buyer rời hoặc Seller hủy trước ký quỹ. |
| GET `/transactions/{id}/invite` | Người bán lấy lại link còn hạn để chia sẻ từ thiết bị khác. Lượt giữ chỗ vẫn được giữ. |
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
| POST `/logistics/carrier` | Cầu nối hãng vận chuyển ký HMAC-SHA256 bằng bí mật dành riêng cho luồng này. |

Bảng quản trị đếm số đơn trong 30 ngày từ lúc mở lời mời, qua giữ chỗ, gửi chữ ký và được Stellar xác nhận. Khi còn tối đa 24 giờ tới hạn hậu kiểm, gửi hàng hoàn hoặc kiểm tra hàng hoàn, worker ghi một thông báo trong ứng dụng cho bên cần hành động.

### Kết nối hãng vận chuyển

Đặt `VPAY_CARRIER_RELAY_URL` và `VPAY_CARRIER_RELAY_TOKEN` cho cầu nối HTTPS của hãng đã chọn. Worker đăng ký vận đơn bằng POST JSON `{deal,leg,tracking,binding,sender,recipient}`, dùng Bearer token và `Idempotency-Key`. Cầu nối cần loại trùng theo khóa này và xác thực sự kiện gốc của hãng trước khi gửi về VPay. Đặt `VPAY_CARRIER_WEBHOOK_SECRET` riêng, dài tối thiểu 32 ký tự, và cấu hình callback tới `POST /api/v1/logistics/carrier`.

Callback gửi các trường `eventId,deal,leg,tracking,binding,sender,recipient,kind,at` cùng header `x-vpay-time` là Unix giây và `x-vpay-signature` là HMAC-SHA256 dạng hex của chuỗi `timestamp + "." + JSON.stringify(values)`. `values` là mảng giá trị theo đúng thứ tự trường trên. Ánh xạ trạng thái gốc sang `Accepted`, `InTransit`, `Delivered`, `Failed`, `Lost`, `NoHandover` hoặc `Conflict`. VPay đối chiếu mã kiện, chiều vận chuyển và các bên trước khi worker cập nhật hợp đồng. Đơn đã khai vận đơn mô phỏng tiếp tục nhận callback từ adapter mô phỏng.

### Báo giá và tạo vận đơn giao đi

Đặt `VPAY_CARRIER_BOOKING_URL` thành endpoint HTTPS của cầu nối, cùng `VPAY_CARRIER_RELAY_TOKEN` và `VPAY_CARRIER_WEBHOOK_SECRET`. Người bán dùng màn hình khai vận chuyển để gửi thông tin đã được phép chia sẻ. VPay gửi thông tin giao nhận để lấy báo giá và lưu mã báo giá, dịch vụ, giá VND và hạn dùng. Địa chỉ và số điện thoại được giữ phía đối tác theo tham chiếu báo giá.

| Tác vụ relay | Đầu vào và kết quả |
| --- | --- |
| `quote` | Nhận `deal,sender,recipient,weightGrams`. Hai đối tượng liên hệ có `name,phone,address`. Trả `offers` gồm `reference,carrier,service,priceVnd,expires`. Relay chỉ báo giá ở bước này. |
| `book` | Nhận `deal,leg,quote,priceVnd,binding,sender,recipient`. Hai trường bên giao dịch là địa chỉ ví để đối chiếu callback. Trả `{quote,state:"BOOKED",tracking,priceVnd}` hoặc `{quote,state:"REJECTED"}` khi chắc chắn yêu cầu kết thúc mà chưa cấp vận đơn. |
| `lookup` | Dùng cùng `Idempotency-Key` của lần tạo để tra cứu sau khi giao dịch đổi pha hoặc báo giá hết hạn. Chỉ trả kết quả hiện có. Khi chưa có kết quả chắc chắn, trả lỗi tạm thời để worker tiếp tục đối soát. |

Relay phải loại trùng thao tác tạo vận đơn và phí phát sinh bằng `Idempotency-Key`. VPay chỉ lưu vận đơn ở trạng thái `Declared`. Việc xác nhận đã bàn giao vẫn cần callback hãng có chữ ký. Phí vận chuyển do đối tác xử lý riêng.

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

Runner chọn hợp đồng đang hoạt động theo cấu hình API, ưu tiên USDC. Mỗi lần chạy tạo một giao dịch với 1 USDC hoặc 1 XLM Testnet, ký challenge và XDR trong tiến trình client, gửi sự kiện hãng mô phỏng rồi xác minh số tiền ký quỹ và số dư giải ngân trên ledger. Khi dùng USDC, có thể đặt `VPAY_TESTNET_BUYER_SECRET` cho ví thử đã có USDC hoặc `VPAY_TESTNET_USDC_DISTRIBUTOR_SECRET` để cấp USDC thử cho ví mới.

Các chế độ `split`, `refund`, `return`, `return-dispute` dùng thêm biến môi trường **chỉ cho tiến trình chạy test** `VPAY_SMOKE_ADMIN_SECRET`, trùng ví Admin của deployment Testnet dùng để nghiệm thu. Các chế độ này tự tạo một Resolver thử, đăng ký quyền, ký phân công và quyết định. Runner in mã escrow và transaction hash để đối chiếu. Kiểm tra popup và tương tác của extension Varial thật qua trang chi tiết giao dịch dưới `/app/transactions`.
