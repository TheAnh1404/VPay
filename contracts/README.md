# Escrow Soroban

Một instance quản lý nhiều escrow. Constructor nhận địa chỉ Stellar Asset Contract, địa chỉ coordinator và địa chỉ Admin. Config nằm trong instance storage. Mỗi escrow có một persistent entry riêng với khóa `BytesN<32>`. ID, digest, số tiền, địa chỉ, thời hạn và kết quả tài chính nằm trên chain. Tệp và nội dung khiếu nại nằm trong DB có phân quyền.

## Build và triển khai Testnet

Từ thư mục `contracts`, cài Rust với target `wasm32v1-none` và Stellar CLI. Tạo một danh tính Testnet trong keystore CLI để trả phí triển khai. Chuẩn bị một ví coordinator Testnet riêng có XLM thử nghiệm để worker trả phí, cùng địa chỉ ví Varial của Admin. Với PowerShell, thay các biến môi trường dưới đây bằng **địa chỉ công khai**.

```powershell
rustup target add wasm32v1-none
cargo test --workspace
stellar contract build
$nativeAsset = node -e "const {Asset,Networks}=require('@stellar/stellar-sdk'); console.log(Asset.native().contractId(Networks.TESTNET))"
stellar contract deploy --network testnet --source vpay-deployer --wasm target/wasm32v1-none/release/vpay_escrow.wasm -- --token $nativeAsset --coordinator $env:VPAY_COORDINATOR_ADDRESS --admin $env:VPAY_ADMIN_ADDRESS
```

Đưa contract ID trả về vào `apps/api/.env.local`. Cấu hình bí mật coordinator chỉ trong môi trường server. Khóa Buyer, Seller, Admin và Resolver do các ví của họ giữ. API đối chiếu passphrase, SAC, Admin và coordinator với constructor trước khi chuẩn bị giao dịch.

## Điều kiện tài chính

| Hàm | Người xác thực và hiệu lực |
| --- | --- |
| `fund(id, offer)` | Buyer và coordinator cùng xác thực một offer còn hạn. Contract chuyển đúng amount vào chính nó rồi tạo escrow trong cùng một lần thực thi. ID chỉ dùng một lần. |
| `request_cancel`, `cancel` | Buyer yêu cầu khi Funded. Coordinator xác thực kết quả chưa bàn giao để hoàn. Sự kiện bàn giao được xác minh có thể chuyển CancelPending sang Shipped. |
| `shipped`, `delivered` | Coordinator ghi mốc do adapter xác minh. Chỉ mốc giao hợp lệ mới bắt đầu hậu kiểm. |
| `release(id, early)` | Hậu kiểm thường cho phép Buyer xác nhận sớm, hàng hoàn cho phép Seller xác nhận sớm. Hết hạn thì bất kỳ nguồn trả phí nào cũng gọi được. |
| `dispute` | Ví của bên liên quan đóng băng escrow. Hàng hoàn đang kiểm tra chỉ Seller được khiếu nại. |
| `incident` | Coordinator ghi nhận ngoại lệ giao nhận đã xác minh hoặc nghĩa vụ hoàn quá hạn và chuyển hồ sơ sang phân xử. |
| `assign` | Admin chỉ định hoặc thay Resolver cho hồ sơ đang tranh chấp. Contract kiểm tra phiên bản và loại trừ các bên xung đột. |
| `decide` | Resolver được phân công ký đúng ID, revision, hash kết luận và số trả Buyer. Seller nhận phần còn lại. Kết luận cần trả hàng giữ toàn bộ số tiền trong contract. |
| `get`, `settings`, `maintain` | Đọc escrow, đọc config và gia hạn TTL của dữ liệu cùng instance/code. |

Mỗi lần thay đổi nghiệp vụ tăng revision và phát sự kiện có topic `(escrow, id)`. Quyết toán đặt trạng thái cuối rồi gọi SAC. Soroban rollback toàn bộ lần gọi nếu có chuyển token thất bại. Bộ test dùng SAC và kiểm tra số dư hai bên cùng số dư vault.

## Deadline và phục hồi

Thời gian dùng giây Unix theo ledger. Với khiếu nại hàng đã giao, điều kiện là `ledger.timestamp < deadline`. Với quyết toán theo hạn, điều kiện là `ledger.timestamp >= deadline`. Lúc gửi form, ký XDR, hay nhận HTTP 202 đều là trạng thái chờ. Tranh chấp có hiệu lực khi ledger đã ghi nhận. Khi cần quyết định gấp, hai bên có thể gửi lệnh từ ví và đối soát ngay trong trang giao dịch.

Worker duy trì TTL của hồ sơ hoạt động. Khi gặp dữ liệu đã archive, xử lý cảnh báo RestoreOrReconcile, phục hồi instance/code và entry bằng Stellar CLI rồi gọi API đối soát. Khóa XDR của escrow là `xdr.ScVal.scvBytes(Buffer.from(id, "hex")).toXDR("base64")` trong JS SDK. Lịch sử phục hồi tài sản dựa trên dữ liệu persistent và receipt đã lưu. [Phục hồi instance](https://developers.stellar.org/docs/tools/cli/cookbook/restore-contract-instance) · [Phục hồi entry](https://developers.stellar.org/docs/tools/cli/cookbook/restore-contract-storage)
