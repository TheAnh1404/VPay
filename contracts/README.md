# Escrow Soroban (V2 · Circle USDC + Legacy XLM)

Một instance quản lý nhiều escrow cho một tài sản SAC duy nhất (tách riêng instance Circle USDC và instance XLM legacy để cô lập thanh khoản và giữ đối soát các đơn XLM cũ). Constructor nhận địa chỉ Stellar Asset Contract (`token`), địa chỉ `coordinator` và địa chỉ `admin` (tất cả phải khác nhau và khác địa chỉ contract vault), đồng thời gia hạn instance TTL ngay khi triển khai. Config và trạng thái `paused` nằm trong instance storage. Mỗi escrow có một persistent entry riêng với khóa `BytesN<32>`. ID, digest, số tiền (7 chữ số thập phân SAC, `1 USDC = 10_000_000` đơn vị nhỏ nhất), địa chỉ, thời hạn và kết quả tài chính nằm trên chain. Tệp và nội dung khiếu nại nằm trong DB có phân quyền.

## Build và triển khai Testnet (Circle USDC SAC)

Từ thư mục `contracts`, cài Rust với target `wasm32v1-none`. Chuẩn bị ba ví Testnet riêng cho deployer, coordinator và Admin. Cấp XLM thử nghiệm cho deployer và coordinator. Dùng [issuer Circle USDC trên Stellar Testnet](https://developers.circle.com/stablecoins/usdc-contract-addresses#testnet). Contract kiểm tra token có 7 chữ số thập phân ngay khi khởi tạo.

```powershell
rustup target add wasm32v1-none
cargo test --workspace --locked
cargo build --workspace --locked --target wasm32v1-none --release
```

Cấu hình `VPAY_COORDINATOR_SECRET` và `VPAY_ADMIN_ADDRESS` trong `apps/api/.env.local`. Cấp `VPAY_TESTNET_DEPLOYER_SECRET` cho tiến trình triển khai. Từ thư mục gốc, chạy:

```powershell
npm --workspace=apps/api run deploy:usdc:testnet
# Hoặc kiểm tra cấu hình + SAC + contract đã triển khai (không ghi ledger):
npm --workspace=apps/api run deploy:usdc:testnet -- --check
# Kiểm tra smoke config / khởi chạy kịch bản Testnet (release, vnd-quoted, expiry, cancel, split, refund, return, return-dispute):
npm --workspace=apps/api run smoke:testnet -- --check
npm --workspace=apps/api run smoke:testnet -- vnd-quoted
```

Lệnh triển khai xác minh RPC đang ở Testnet, đọc SAC Circle USDC (`decimals() == 7`) trên ledger, rồi triển khai và in ID escrow cùng `VPAY_TOKEN_SAC_ADDRESS` sau khi xác minh cấu hình, `version() == 2` và `is_paused() == false`. Chạy lại với cùng WASM và các ví sẽ tìm lại cùng instance nếu giao dịch trước đã được xác nhận.

Trong `apps/api/.env.local`, đặt `SOROBAN_ESCROW_CONTRACT_ID_USDC` bằng ID vừa triển khai. Nếu cần giữ đối soát cho hợp đồng XLM cũ, đặt thêm `SOROBAN_ESCROW_CONTRACT_ID_XLM_LEGACY`. Nếu đang dùng registry `VPAY_ESCROW_CONTRACTS`, thêm hợp đồng USDC vào registry với `status: "active"` vì registry có ưu tiên cao hơn các biến ID riêng.

Sau khi khởi động lại API và worker, người bán có thể chọn **Ký quỹ trực tiếp bằng Circle USDC** hoặc **Niêm yết VND, ký quỹ USDC**. Cả ví người mua và người bán (`G...`) cần trustline Circle USDC hợp lệ và XLM để duy trì dự trữ, trả phí mạng. API đối chiếu passphrase, SAC, Admin và coordinator với thiết lập của hợp đồng trước khi chuẩn bị giao dịch.

## Điều kiện tài chính (V2)

| Hàm | Người xác thực và hiệu lực |
| --- | --- |
| `fund(id, offer)` | Bị chặn nếu `is_paused() == true`. Buyer và coordinator cùng xác thực một offer còn hạn (`now < offer.fund_until`, dùng chung với hạn tỷ giá VND). Từ chối `amount <= 0`, cửa sổ thời gian ngoài `[1, 2_592_000]`, hoặc `buyer`/`seller` trùng nhau hay trùng `coordinator`/`admin`/`token`/contract vault. Contract chuyển đúng `amount` từ Buyer vào vault rồi tạo escrow trong cùng một lần thực thi. ID chỉ dùng một lần. |
| `request_cancel`, `cancel` | Buyer yêu cầu khi Funded. Coordinator xác thực kết quả chưa bàn giao để hoàn. Sự kiện bàn giao được xác minh có thể chuyển CancelPending sang Shipped. |
| `shipped`, `delivered` | Coordinator ghi mốc do adapter xác minh. `shipped` kiểm tra `at <= s.deadline` (khớp `ship_window`). `delivered` yêu cầu `now < at + inspection` để bảo vệ cửa sổ hậu kiểm; báo cáo giao hàng trễ quá cửa sổ hậu kiểm sẽ bị từ chối (`Error::Time`) và chuyển xử lý qua `incident`. |
| `release(id, early)` | Hậu kiểm thường cho phép Buyer xác nhận sớm, hàng hoàn cho phép Seller xác nhận sớm. Hết hạn thì bất kỳ nguồn trả phí nào cũng gọi được. |
| `dispute` | Ví của bên liên quan đóng băng escrow. Hàng hoàn đang kiểm tra chỉ Seller được khiếu nại. |
| `incident` | Coordinator ghi nhận ngoại lệ giao nhận đã xác minh, báo cáo giao trễ quá cửa sổ hậu kiểm, hoặc nghĩa vụ hoàn quá hạn và chuyển hồ sơ sang phân xử. |
| `assign` | Admin chỉ định hoặc thay Resolver cho hồ sơ đang tranh chấp. Contract kiểm tra phiên bản và loại trừ các bên xung đột (`admin`, `coordinator`, `token`, contract vault, `buyer`, `seller`). |
| `decide` | Resolver được phân công ký đúng ID, revision, hash kết luận và số trả Buyer. Seller nhận phần còn lại. Kết luận cần trả hàng giữ toàn bộ số tiền trong contract. |
| `claim(id, party)` | Pull-claim dự phòng khi thanh toán `pay()` trực tiếp qua SAC thất bại (ví dụ một bên đóng trustline USDC hoặc bị Circle đóng băng theo `AUTH_REVOCABLE`), tránh kẹt phần tiền của bên còn lại trong giao dịch `Split`. |
| `set_coordinator`, `set_paused` | Chỉ Admin gọi được để xoay vòng khóa coordinator hoặc tạm dừng `fund()` mới (không ảnh hưởng các escrow đang hoạt động). |
| `get`, `settings`, `version`, `unclaimed`, `maintain` | Đọc escrow, config, phiên bản (`2`), số dư chờ nhận (`Unclaimed`) và gia hạn TTL (`maintain` yêu cầu `id` tồn tại). |

Mỗi lần thay đổi nghiệp vụ tăng revision và phát sự kiện `(escrow, id) -> (revision, phase)`, đồng thời `fund`/`pay`/`claim` phát thêm sự kiện có cấu trúc (`funded`, `settled`, `unclaimed`, `claimed`, `admin`). Quyết toán đặt trạng thái cuối trước khi gọi SAC. Nếu đẩy tiền thất bại cho một bên, phần tiền đó được ghi vào `Unclaimed(id, party)` để rút qua `claim` khi trustline hợp lệ trở lại. Bộ test dùng SAC mô phỏng cả khóa/mở quyền (`set_authorized`) và số tiền 7 chữ số thập phân.

## Deadline và phục hồi

Thời gian dùng giây Unix theo ledger. Với khiếu nại hàng đã giao, điều kiện là `ledger.timestamp < deadline`. Với quyết toán theo hạn, điều kiện là `ledger.timestamp >= deadline`. Lúc gửi form, ký XDR, hay nhận HTTP 202 đều là trạng thái chờ. Tranh chấp có hiệu lực khi ledger đã ghi nhận. Khi cần quyết định gấp, hai bên có thể gửi lệnh từ ví và đối soát ngay trong trang giao dịch.

Worker duy trì TTL của hồ sơ hoạt động. Khi gặp dữ liệu đã archive, xử lý cảnh báo RestoreOrReconcile, phục hồi instance/code và entry bằng Stellar CLI rồi gọi API đối soát. Khóa XDR của escrow là `xdr.ScVal.scvBytes(Buffer.from(id, "hex")).toXDR("base64")` trong JS SDK. Lịch sử phục hồi tài sản dựa trên dữ liệu persistent và receipt đã lưu. [Phục hồi instance](https://developers.stellar.org/docs/tools/cli/cookbook/restore-contract-instance) · [Phục hồi entry](https://developers.stellar.org/docs/tools/cli/cookbook/restore-contract-storage)
