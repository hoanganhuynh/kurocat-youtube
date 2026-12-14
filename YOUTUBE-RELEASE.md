Bản custom từ KuroCat 5.2.4 (MIT), thêm **máy nghe nhạc YouTube** trong mục 3D Piano → YouTube. Giữ các tính năng KuroCat gốc.

- English là mặc định cho Auto; vẫn có thể chọn ngôn ngữ khác trong Settings.
- Dán nhiều link video hoặc playlist, mỗi dòng một link, bấm **Thêm vào hàng chờ**. Playlist được nhập thành các bài trong danh sách.
- Chỉ phát âm thanh gốc, không hiện video. Mèo diễn animation minh hoạ, không nhận diện nốt; pause/buffering/dừng thì mèo nghỉ.
- Có thanh thời gian kéo tua, play/pause, trước/sau, dừng, âm lượng và repeat tắt / cả hàng chờ / một bài.
- Hàng chờ, repeat và âm lượng được lưu lại trên máy. Có thể đóng bảng điều khiển hoặc sang Stage trong lúc nghe.
- Không cần MIDI, Python, bộ kết nối hoặc server của chủ trang. Các công cụ yt-dlp và Deno được đóng gói sẵn, kiểm tra SHA-256 khi build; giấy phép đi kèm app.
- Cần Internet đến YouTube. Video riêng tư, yêu cầu đăng nhập/xác minh hoặc một số nguồn bị YouTube chặn có thể không phát; công cụ không tự đọc cookie hay vượt xác minh. Có thể cần nhấn Phát sau khi bài sẵn sàng trên macOS.

**Mac:** `.dmg` hoặc `.zip`, Universal cho Apple Silicon và Intel, macOS 12 trở lên (theo yêu cầu bộ phát đóng gói). **Windows:** `Windows-x64-setup.exe`, Windows 10/11 x64.

Trước khi thay bản, thoát KuroCat và sao lưu dữ liệu: Mac ở `~/Library/Application Support/kuro-cat-pet`; Windows ở `%APPDATA%\kuro-cat-pet`. Nếu trình gỡ hỏi xoá dữ liệu, giữ lại. Cài bản custom vào vị trí bản cũ; cùng định danh ứng dụng và đường dẫn dữ liệu. Không tự xoá skin, mèo, thiết lập hoặc bài piano của người dùng.

Bản custom chưa có chứng chỉ phát hành Apple/Windows: Mac ký ad hoc, Windows chưa Authenticode. Không tự thay app đang chạy. Bản cập nhật từ nguồn chính thức về sau có thể thay phần custom này.

Mã nguồn gốc: https://github.com/qianyiai/KuroCat · MIT. Đây là fork độc lập, không phải bản phát hành chính thức của tác giả KuroCat.
