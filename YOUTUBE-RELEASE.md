Bản custom từ KuroCat 5.2.4 (MIT), thêm tab **YouTube** trong 3D Piano.

- Dán nhiều link video hoặc playlist, mỗi dòng một link, bấm **Thêm vào hàng chờ**, rồi bấm Play trên video nếu trình duyệt yêu cầu.
- Nghe âm thanh gốc của YouTube; mèo diễn animation minh hoạ, không nhận diện nốt.
- Hàng chờ giữ lại sau khi mở app. Hết một video/playlist sẽ sang link tiếp theo; có nút bỏ từng link.
- Pause/buffering/dừng thì mèo nghỉ. Playlist tự chuyển bài bằng YouTube; có nút Trước/Sau.
- Giữ tab YouTube và bảng player mở khi nghe. Đổi mục hoặc đóng bảng sẽ pause.
- Tăng trần JS heap Windows từ 40 lên 256 MB để trình phát YouTube hoạt động; các cửa sổ vẫn dùng bộ cờ WebView2 đồng nhất.
- Các chức năng KuroCat khác được giữ lại. Không cần Python, MIDI, bộ kết nối hoặc server chuyển nhạc.
- Cần Internet đến YouTube và trang player tĩnh trên GitHub Pages. Video/playlist phải được YouTube cho phép nhúng; nội dung riêng tư hoặc giới hạn có thể không phát được.

**Mac:** `.dmg` hoặc `.zip`, Universal cho Apple Silicon và Intel. **Windows:** `Windows-x64-setup.exe`, Windows 10/11 x64.

Đây là bản custom, chưa có chứng chỉ phát hành Apple/Windows: macOS có chữ ký ad hoc, Windows chưa Authenticode. Không thay thế app đang chạy tự động. Thoát KuroCat trước khi cài; giữ nguyên dữ liệu/thiết lập hiện có. Bản cập nhật từ nguồn chính thức về sau có thể thay thế phần custom này.

Mã nguồn gốc và giấy phép: https://github.com/qianyiai/KuroCat · MIT. Bản custom không phải phát hành chính thức của tác giả KuroCat.
