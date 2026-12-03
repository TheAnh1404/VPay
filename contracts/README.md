# Escrow Soroban (V2 · Circle USDC + Legacy XLM)

Một instance quản lý nhiều escrow cho một tài sản SAC duy nhất (tách riêng instance Circle USDC và instance XLM legacy để cô lập thanh khoản và giữ đối soát các đơn XLM cũ). Constructor nhận địa chỉ Stellar Asset Contract (`token`), địa chỉ `coordinator` và địa chỉ `admin` (tất cả phải khác nhau và khác địa chỉ contract vault), đồng thời gia hạn instance TTL ngay khi triển khai. Config và trạng thái `paused` nằm trong instance storage. Mỗi escrow có một persistent entry riêng với khóa `BytesN<32>`. ID, digest, số tiền (7 chữ số thập phân SAC, `1 USDC = 10_000_000` đơn vị nhỏ nhất), địa chỉ, thời hạn và kết quả tài chính nằm trên chain. Tệp và nội dung khiếu nại nằm trong DB có phân quyền.

## Build và triển khai Testnet (Circle USDC SAC)

Từ thư mục `contracts`, cài Rust với target `wasm32v1-none` và Stellar CLI. Tạo một danh tính Testnet trong keystore CLI để trả phí triển khai. Chuẩn bị một ví coordinator Testnet riêng có XLM thử nghiệm để worker trả phí, cùng địa chỉ ví Varial của Admin và địa chỉ phát hành Circle USDC Testnet (`VPAY_USDC_ISSUER`).

```powershell
rustup target add wasm32v1-none
cargo test --workspace
stellar contract build
$usdcSac = node -e "const {Asset,Networks}=require('@stellar/stellar-sdk'); console.log(new Asset('USDC', process.env.VPAY_USDC_ISSUER).contractId(Networks.TESTNET))"
stellar contract deploy --network testnet --source vpay-deployer --wasm target/wasm32v1-none/release/vpay_escrow.wasm -- --token $usdcSac --coordinator $env:VPAY_COORDINATOR_ADDRESS --admin $env:VPAY_ADMIN_ADDRESS
```

Đưa contract ID USDC mới (`SOROBAN_ESCROW_CONTRACT_ID_USDC`) và contract ID XLM cũ (`SOROBAN_ESCROW_CONTRACT_ID_XLM_LEGACY`) vào registry `VPAY_ESCROW_CONTRACTS` trong `apps/api/.env.local` (XLM giữ ở trạng thái `legacy_read_only`). Smart contract (`C...`) giữ số dư SAC trong `ContractData` nên **không cần trustline**, nhưng cả ví Buyer và Seller (`G...`) đều phải có trustline Circle USDC đã được cấp phép (và đủ XLM dự trữ 0.5 XLM/trustline + phí mạng XLM). API đối chiếu passphrase, SAC, Admin và coordinator với constructor (`settings()`) trước khi chuẩn bị giao dịch.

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
