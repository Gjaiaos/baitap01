# ExamPro – Hệ thống thi trắc nghiệm trực tuyến
## Cấu trúc
```
exam-system/
├─ server.js          # Backend Express + API + auth JWT + phân quyền + gọi Gemini AI
├─ database.sql       # Schema (tự chạy khi khởi động; SQLite)
├─ package.json  .env.example
├─ public/index.html  # Giao diện Admin / Giáo viên / Học sinh
└─ uploads/exams, uploads/recordings   # tự tạo khi chạy
```
## Chạy thử trên máy
1. Cài Node.js ≥ 18.  2. `cp .env.example .env` rồi điền `JWT_SECRET`, `GEMINI_API_KEY`, mật khẩu admin.
3. `npm install` → `npm start` → mở http://localhost:3000 (localhost được phép dùng camera/micro).
4. Đăng nhập Admin (mặc định `admin / Admin@123` – đổi trong .env). Giáo viên đăng ký → Admin duyệt → GV tạo đề → bấm "Sao chép link" gửi học sinh (dạng `/?exam=MÃ`).
## Đưa lên server thật (Ubuntu VPS)
1. Cài Node 20, `git`/upload mã nguồn, `npm ci --omit=dev`, tạo `.env` (JWT_SECRET dài, ngẫu nhiên).
2. `sudo npm i -g pm2 && pm2 start server.js --name exam && pm2 save && pm2 startup`.
3. Nginx reverse proxy tới `127.0.0.1:3000`, đặt `client_max_body_size 600m;`.
4. **Bắt buộc HTTPS** (camera/micro chỉ chạy trên HTTPS): `sudo certbot --nginx -d ten-mien.vn`.
5. Sao lưu định kỳ `exam.db` và thư mục `uploads/`. Không public thư mục `uploads` qua Nginx (video chỉ phát qua API có token).
## Chuyển sang MySQL
Đổi kiểu `INTEGER PRIMARY KEY AUTOINCREMENT` → `INT AUTO_INCREMENT PRIMARY KEY`, thay `better-sqlite3` bằng `mysql2` (cần viết lại lớp truy cập DB).

> Nếu đã có file exam.db từ bản cũ: server tự thêm cột `email` khi khởi động.

## Tính năng nâng cấp
Xem trực tiếp (ảnh cập nhật ~2,5 giây, không lưu) · phát hiện không thấy mặt/nhiều người/tiếng ồn (trình duyệt Chrome hỗ trợ FaceDetector) · sửa câu hỏi AI tách · file Word/PDF/ảnh · công thức LaTeX `$...$` · phổ điểm + câu sai nhiều nhất · xuất Excel (CSV) · thêm giờ/mở lại bài · chống đăng nhập sai (10 lần/15 phút) · Admin đặt lại mật khẩu GV · video tự xóa sau `VIDEO_DAYS` ngày · nhật ký hoạt động.
## Chống chụp màn hình
Web không thể chặn hẳn việc chụp màn hình hay chụp bằng điện thoại. Hệ thống làm: làm mờ nội dung khi cửa sổ mất tiêu điểm (Win+Shift+S, Alt+Tab), bắt phím PrintScreen/Windows/Cmd + xóa clipboard, chặn in, và phủ watermark họ tên + mã bài làm lên toàn màn hình để truy vết khi bị rò rỉ.

## Lớp học & ngân hàng câu hỏi
- Tab **Lớp học**: tạo lớp từ file Excel/CSV (cột A mã, cột B họ tên, dòng 1 tiêu đề; đọc ngay trên trình duyệt bằng SheetJS). Đề giao cho lớp: học sinh chỉ nhập mã, hệ thống tự điền họ tên, mỗi mã chỉ làm 1 lần.
- **Tạo đề từ ngân hàng**: chọn nhiều đề cũ, lấy ngẫu nhiên N câu thành đề mới.
- CSDL: SQLite chế độ WAL (phục vụ tốt hàng trăm thí sinh đồng thời trên 1 server). Cần nhiều máy chủ mới nên chuyển MySQL.

## Mới
- Giao diện gộp **1 file** `public/index.html`; link làm bài là `/?exam=MÃ`.
- Giáo viên: 📢 gửi thông báo tới cả phòng thi, ⛔ buộc nộp bài từng em (ở màn Xem trực tiếp), 🔄 chấm lại toàn bộ bài đã nộp sau khi sửa đáp án.

## Triển khai trên Render
- **Gói Free không dùng được cho thi thật**: hệ thống file bị xóa mỗi lần deploy/khởi động lại/tự ngủ nên mất `exam.db` và video. Dùng gói trả phí + **Persistent Disk** (file `render.yaml` đã cấu hình sẵn).
- Gắn disk tại `/var/data` và đặt biến môi trường `DATA_DIR=/var/data` (DB và thư mục `uploads/` sẽ nằm trên disk).
- Biến môi trường cần đặt trong Render: `GEMINI_API_KEY`, `JWT_SECRET`, `ADMIN_PASS` (và `DATA_DIR`). Không đưa file `.env` lên GitHub.
- Link làm bài: `https://<tên-service>.onrender.com/?exam=MÃ` (nút "Sao chép link" tự tạo đúng).
- `/healthz` dùng cho health check. Cần Node ≥ 20 (đã ghim Node 22 bằng `.node-version`).

## Bản sửa lỗi 1.1.0
- Chuyển AI từ Claude sang **Gemini** (thử lại khi quá tải, cứu JSON bị cắt, sửa công thức LaTeX bị hỏng, báo lỗi rõ ràng).
- Hỗ trợ `DATA_DIR` (Persistent Disk); nâng `better-sqlite3` lên 12 (bản 11 không có sẵn bản cài cho Node 24 nên lỗi build).
- Đồng hồ thi dùng giờ máy chủ (trước đây lệch nếu đồng hồ máy học sinh sai).
- Video giám sát nhẹ hơn khoảng 8 lần (trước ~840 MB cho 45 phút, vượt giới hạn upload 500 MB); trình duyệt không quay được vẫn thi bình thường.
- Đề giao cho lớp không còn bị chặn nhầm khi nhiều học sinh dùng chung Wi-Fi.
- Giới hạn đăng nhập chỉ đếm lần **sai** (trước đây cả trường đăng nhập đúng vẫn bị khóa sau 10 lần).
- Xóa đề sẽ xóa luôn video và file đề gốc trên đĩa; mỗi bài chỉ giữ 1 video.
- Chặn công thức độc hại khi xuất Excel; làm sạch đáp án gửi lên; kiểm tra giờ mở/đóng, định dạng file, độ dài dữ liệu.
- Lỗi luôn trả về dạng JSON (không còn trang HTML lỗi làm hỏng giao diện); tự đăng xuất khi hết phiên; thông báo khi link bài thi sai.
- Sửa rò rỉ bộ nhớ (ảnh xem trực tiếp, bộ đếm đăng nhập); thêm header bảo mật cơ bản; cảnh báo khi dùng JWT_SECRET/mật khẩu admin mặc định.

## 🤖 AI soạn câu hỏi từ câu lệnh (mới, v1.2.0)
Giáo viên bấm **"AI soạn câu hỏi từ câu lệnh"** trên trang chủ rồi gõ câu lệnh, ví dụ:
- `Tạo 100 câu hỏi ABCD môn Toán lớp 12 về hàm số`
- `Soạn 10 câu đúng sai môn Lịch sử lớp 9, mức độ thông hiểu`
- `Tạo 30 câu ABCD và 10 câu đúng sai môn Hóa học lớp 10` (nhiều dạng cùng lúc)

Cách hoạt động:
1. Gemini hiểu câu lệnh (số câu, dạng câu, môn, lớp, chủ đề, mức độ).
2. Soạn từng đợt tối đa 20 câu, có đáp án đúng và lời giải; tự loại câu trùng/không hợp lệ và bù thêm nếu thiếu. Đáp án đúng được trộn đều giữa A-D.
3. **Giáo viên chọn câu** (v1.3.0): kết quả là bản nháp chưa lưu, mặc định chọn hết, bỏ tick câu không muốn dùng rồi bấm **Thêm … câu vào đề**. Bản nháp giữ 6 giờ trong bộ nhớ máy chủ (mất nếu máy chủ khởi động lại).
4. Câu được chọn lưu vào **đề mới** (giờ mở/đóng để trống = mở ngay, đóng sau 7 ngày; thời lượng tự đề xuất) hoặc **thêm vào đề có sẵn**.
5. Sau khi lưu có nút **tải file Word (có đáp án)**, sao chép link làm bài, sửa câu hỏi. Lời giải cũng hiện trong màn hình "Sửa câu hỏi".

Ghi chú: câu Đúng/Sai được lưu dạng 2 lựa chọn "Đúng"/"Sai". Mỗi giáo viên chỉ chạy 1 yêu cầu AI tại một thời điểm. Giới hạn số câu mỗi lần đặt bằng `MAX_AI_QUESTIONS` (mặc định 200). Nếu AI bị gián đoạn giữa chừng, các câu đã soạn vẫn hiện trong bản nháp kèm cảnh báo. **Luôn đọc lại câu hỏi AI soạn trước khi cho học sinh thi.**
