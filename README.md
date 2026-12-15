# Phần Mềm Quản Lý Phòng Server

Ứng dụng web nội bộ (chạy trên trình duyệt PC và điện thoại, lưu dữ liệu cục bộ bằng SQLite) phục vụ công tác kiểm tra và quản lý môi trường phòng server.

## Tính năng chính

1. **Ghi nhận nhiệt độ & độ ẩm**
   - Nhập thông số nhiệt độ (°C) và độ ẩm (% RH) đo thực tế.
   - Đánh giá tự động theo ngưỡng tiêu chuẩn (mặc định `18–27°C`, `40–60% RH`, có thể tùy chỉnh trong Quản trị).
   - Hiển thị trạng thái **Bình thường** hoặc **Cảnh báo vượt ngưỡng** ngay khi nhập và trên bảng tổng quan.
   - Biểu đồ xu hướng 14 lượt kiểm tra gần nhất.

2. **Ghi nhận thời gian kiểm tra**
   - Tự động điền ngày giờ hiện tại (có đồng hồ thời gian thực và nút **Lấy giờ hiện tại**), hỗ trợ chọn ca trực (`Sáng`, `Chiều`, `Tối`, `Đột xuất`).
   - Hệ thống đồng thời lưu **thời gian kiểm tra** và **thời gian xác nhận thực tế** trên máy chủ để đảm bảo tính minh bạch.

3. **Xác nhận người kiểm tra**
   - Đăng nhập bằng tài khoản nhân viên riêng biệt (mật khẩu băm `scrypt`, phiên làm việc HttpOnly cookie).
   - Khung **ký tên trực tiếp trên màn hình** (hỗ trợ cả chuột trên máy tính và cảm ứng trên điện thoại/tablet).
   - Ô tích cam kết xác nhận trước khi lưu.
   - Tự động sinh **mã xác thực toàn vẹn SHA-256** cho từng phiếu kiểm tra và hiển thị trên biên bản chi tiết.

4. **Nhật ký, xuất báo cáo & quản trị**
   - Lọc lịch sử kiểm tra theo khoảng ngày, nhân viên kiểm tra, trạng thái, ca trực và từ khóa.
   - Xem & in **Biên bản kiểm tra phòng server** (kèm chữ ký điện tử).
   - Xuất file **CSV (UTF-8 BOM)** mở trực tiếp bằng Microsoft Excel.
   - Phân quyền Quản trị viên (`admin`) và Nhân viên kiểm tra (`inspector`), cho phép thêm/khóa tài khoản, đặt lại mật khẩu và cấu hình ngưỡng cảnh báo.

## Yêu cầu hệ thống

- **Node.js v22.5 trở lên** (không cần cài đặt thêm thư viện ngoài; sử dụng sẵn `node:sqlite`, `node:http`, `node:crypto`).

## Cách khởi chạy

### Cách 1: Chạy trực tiếp trên Windows
Nhấp đúp vào tệp `start.bat` trong thư mục dự án.

### Cách 2: Chạy bằng dòng lệnh
```powershell
npm start
```
hoặc:
```powershell
node --no-warnings server.js
```

Mặc định ứng dụng chạy tại cổng `3000`:
- Truy cập trên máy chủ: `http://localhost:3000`
- Truy cập từ PC/điện thoại khác trong mạng nội bộ (LAN): `http://<IP-máy-chủ>:3000` (địa chỉ IP LAN sẽ được in sẵn trên màn hình console khi khởi chạy).

Có thể đổi cổng bằng biến môi trường `PORT`, ví dụ:
```powershell
$env:PORT=8080; node --no-warnings server.js
```

## Tài khoản khởi tạo mặc định

| Vai trò | Tên đăng nhập | Mật khẩu |
| --- | --- | --- |
| Quản trị viên | `admin` | `admin123` |
| Nhân viên kiểm tra 1 | `kythuat1` | `123456` |
| Nhân viên kiểm tra 2 | `kythuat2` | `123456` |

> Khuyến nghị đổi mật khẩu mặc định sau lần đăng nhập đầu tiên bằng nút **Đổi MK** trên thanh tiêu đề.

## Chạy kiểm thử tự động

```powershell
npm test
```

## Dữ liệu lưu trữ

Toàn bộ dữ liệu nhân viên, cấu hình và nhật ký kiểm tra (bao gồm chữ ký) được lưu trong tệp SQLite tại:
`data/server_room.db`
