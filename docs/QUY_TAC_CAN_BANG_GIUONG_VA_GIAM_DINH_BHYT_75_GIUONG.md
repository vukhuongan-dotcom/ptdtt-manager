# Quy Tắc Cân Bằng 75 Giường Bệnh & Giám Định Xuất Toán BHYT (SSoT 2026)

> **Cập nhật:** `02/01/2027` · **Phạm vi:** Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân (`11` phòng, `5` cụm đơn giá, `75` giường vật lý) · **Chuẩn dữ liệu:** `Zero-PHI` (không chứa thông tin định danh người bệnh).  
> **Danh mục máy đọc được:** [`data/bed_clusters_bhyt_2026.json`](../data/bed_clusters_bhyt_2026.json) · **Đối chiếu sơ đồ POD:** [`js/rooms.js`](../js/rooms.js).

---

## 1. Cấu Trúc 5 Cụm Phòng × 3 POD × 75 Mã Giường Vật Lý

Cả `11` phòng trong `ROOM_DATA` (`js/rooms.js`) khớp hoàn toàn với `5` cụm đơn giá và `75` mã giường vật lý chuẩn. Nguyên tắc cứng: **không chuyển chéo khác cụm đơn giá** và **chỉ dùng đúng `75` mã giường hợp lệ**.

| Cụm | Nhóm giá / dịch vụ | Sức chứa | Phòng (POD tại `js/rooms.js`) | Mã giường hợp lệ | Ví dụ mã cấm nhập sai |
|:---:|---|---:|---|---|---|
| **C1** | Phòng thường BHYT (`273,8k–400,4k`) | `45` | `706` (`POD 2`), `707` (`POD 1`), `708–710` (`POD 3`) | `B.7.06–B.7.10` (mỗi phòng `.1` đến `.9`) | `B.7.07.10`, `B.706.4`, `B.709.3`, `B.709.7`, `B.710.7` |
| **C2** | Dịch vụ `580k–650k` | `15` | `705` (`POD 2`), `718` (`POD 1`) | `B.7.05.1–.7`, `B.7.18.1–.8` | `B.7.05.8`, `B.7.05.9`, `B.7.18.9`, `B.705.1` |
| **C3** | Dịch vụ `800k–820k` | `4` | `711` (`POD 2`) | `B.7.11.1–.4` | `B.7.11.5+` |
| **C4** | Dịch vụ `700k–720k` | `5` | `712` (`POD 2`) | `B.7.12.1–.5` | `B.712.3`, `B.7.12.6+` |
| **C5** | Dịch vụ `950k` | `6` | `712A` (`POD 2`), `719` (`POD 2`) | `B.7.12A.1–.3`, `B.7.19.1–.3` | `B.7.12A.4`, `B.7.19.4+` |

---

## 2. Cơ Chế & Công Thức Giám Định Trùng Giường BHYT

- **Khóa đếm số lượt trùng (`W`):** `=COUNTIFS($AC$4:$AC$20268, AC4, $O$4:$O$20268, O4, $C$4:$C$20268, C4)` — đếm theo bộ ba `(mã giường AC, ngày viện phí O, khoa phòng C)`.
- **Công thức tiền xuất toán (`X`):**
  - `W = 1`: `0` đồng (`KHÔNG TRÙNG`).
  - `W = 2` và `AE = 0,5` (cặp `0,5 + 0,5`): `0` đồng (`KHÔNG TRÙNG`).
  - `W = 2`, `R > 1` và `AE = 1`: trừ `50%` (`0,5 × AG × AL`) cho mỗi dòng cả ngày.
  - `W = 3` và `R > 1`: trừ `67%` (`(AE × AG × AL) - (0,33 × AE × AG × AL)`) cho tất cả các dòng (kể cả `0,5`).
  - `W ≥ 4` và `R > 1`: trừ `(1 − 1/W) × AE × AG × AL` (`75%` đến `93,3%`).
  - **Ngoại lệ `R ≤ 1` (điều trị từ trên `4` giờ đến dưới `24` giờ):** BHYT không trừ dòng đó, nhưng nếu ghép chung vào giường có ca `R > 1` vẫn làm tăng `W` của ca đó.

### Bậc Đơn Giá BHYT (`K22.*`) & Mức Hưởng Làm Căn Cứ Ưu Tiên Khi Quá Tải Thật

| Thứ tự ưu tiên giữ `W = 1` | Mã ánh xạ (`Y`) | Đơn giá BHYT (đ/ngày) | Mức phạt khi `W = 2` (`80%` / `100%`) |
|:---:|:---:|---:|---:|
| `1` | `K22.NG1` | `400.400` | `160.160` / `200.200` |
| `2` | `K22.NG2` | `364.400` | `145.760` / `182.200` |
| `3` | `K22.NG3` | `320.700` | `128.280` / `160.350` |
| `4` | `K22.NG4` | `286.700` | `114.680` / `143.350` |
| `5` | `K22.NO2` | `273.800` | `109.520` / `136.900` |

*Mức hưởng thẻ (`AK`/`AL`):* mã `1, 2, 5` → `100%` (`1,0`); mã `3` → `95%` (`0,95`); mã `4` → `80%` (`0,8`).

---

## 3. Bằng Chứng Thực Nghiệm (`15/12/2025 – 29/09/2026`, `20.265` Dòng, `Zero-PHI`)

### 3.1. Giải Phẫu Lỗi Trên Dữ Liệu Gốc Hệ Thống (`AA`)
- Tổng dòng trùng ban đầu: **`10.566` / `20.265` (`52,1%`)**, nguy cơ xuất toán **`1.650.063.573` đồng**.
- Dồn chọn mặc định giường số `.1`: **`5.822` dòng trùng (`946.570.356` đ — `57,4%` tổng tiền lỗi)**.
- Dồn chọn giường số `.2`: `1.416` dòng trùng (`208.078.603` đ — `12,6%`).
- Dồn `W ≥ 5` trên `1` giường: **`3.331` dòng trùng (`588.809.661` đ — `35,7%`)**.
- Ghép nhầm `1` ca cả ngày + `1` ca nửa ngày (`W = 2`): **`834` lượt giường** (và `1.237` lượt cặp `1 + 1`).
- Lỗi nhập sai cú pháp / giường vượt thực kê ở bản sửa tay cũ: **`34` dòng**.

### 3.2. Kết Quả Sau Tối Ưu Toàn Cục (`W ≤ 2`, Đúng `75` Giường Vật Lý)

| Cụm | Sức chứa | Trước (sửa tay): dòng / tiền (đ) | Sau tối ưu: dòng / tiền (đ) | Giảm tiền | Độ lệch chuẩn tải `SD` (Trước → Sau) | Cụm-ngày quá tải |
|:---:|---:|---:|---:|---:|---:|---:|
| **C1** | `45` | `4.980` / `791.363.950` | `1.031` / `115.468.985` | `85,4%` | `273,6 → 11,9` (`-95,6%`) | `83` |
| **C2** | `15` | `1.655` / `244.700.509` | `58` / `6.958.710` | `97,2%` | `199,6 → 30,5` (`-84,7%`) | `19` |
| **C3** | `4` | `266` / `39.759.200` | `7` / `812.780` | `98,0%` | `59,3 → 5,8` (`-90,3%`) | `6` |
| **C4** | `5` | `415` / `65.274.886` | `66` / `8.566.060` | `86,9%` | `74,4 → 5,9` (`-92,1%`) | `38` |
| **C5** | `6` | `403` / `58.908.647` | `9` / `1.069.835` | `98,2%` | `62,6 → 3,2` (`-94,8%`) | `9` |
| **Tổng** | **`75`** | **`7.719` / `1.200.007.191`** | **`1.171` / `132.876.370`** | **`88,9%`** | — | **`155`** |

- **`1.217` / `1.372` cụm-ngày đủ tải:** đạt `0` dòng trùng (`100%`).
- **`155` cụm-ngày quá tải** (thuộc `109` ngày dương lịch, tổng `628` lượt giường thiếu quy đổi): mùa cao điểm **`05–08/2026`** chiếm **`104/155` (`67,1%`)** cụm-ngày và **`101.973.370` đ (`76,7%`)**; đỉnh điểm **`30/06/2026`** tại Cụm 1 thiếu **`19`** giường (`64` cần vs `45` thật).
- Lưu ý tháng `01/2026`: số dòng trùng tăng từ `2` lên `4` (`342.360` đ → `458.615` đ) do bản sửa tay cũ có dùng mã giường ảo (`B.7.18.9`, `B.7.05.8`, `B.7.11.5`, `B.709.7`); sau khi đưa về đúng `75` giường thật, `3` cụm-ngày cao điểm tháng `01/2026` còn mức tối ưu `4` dòng.

---

## 4. Đặc Tả Thuật Toán Tối Ưu Toàn Cục `W ≤ 2` & Kỹ Thuật Vá XML

1. Phân tách độc lập từng cặp `(cụm, ngày O)` (`max(S/K) = 1,80 ≤ 2` trên toàn bộ `1.372` cụm-ngày).
2. Phân `S` dòng thành `F` (`R > 1, AE = 1`), `H` (`R > 1, AE = 0,5`), `Z` (`R ≤ 1`).
3. Số cặp bắt buộc: `P = max(0, S − K)`; số dòng `F` bắt buộc ghép cặp: `m = max(0, 2P − (|H| + |Z|))`.
   - Khi `m = 0`: `0` đồng xuất toán (`F` giữ `W = 1`, `H + Z` ghép `W ≤ 2`).
   - Khi `m > 0`: chọn `m` dòng `F` có tích `AG × AL` nhỏ nhất (hòa giá ưu tiên dòng đang ở giường gốc bị trùng) đưa vào nhóm ghép cặp `pool = F_pair + H + Z` (ưu tiên ghép `F_pair` với `H`/`Z` khi còn, tránh cặp `1 + 1`).
4. Gán mã giường vật lý theo thứ tự ưu tiên giữ gốc `AC = AA` cùng phòng → khác phòng cùng cụm với tải tích lũy `cum_load` thấp nhất; đánh dấu `"x"` tại `AD` chỉ khi `AC ≠ AA`.
5. **Kỹ thuật cập nhật `.xlsx` lớn (`165.589` công thức chia sẻ):** Ưu tiên vá trực tiếp XML (`zipfile` + `lxml.etree`) giữ nguyên công thức sống `W`/`X`/`X2`, cập nhật cache `<v>`, sắp xếp đúng thứ tự cột `<c>`, cập nhật `sst/@count`, gỡ `<filterColumn>`/`hidden`, bật `fullCalcOnLoad="1"` và kiểm định qua `officecli validate` thay vì dùng `openpyxl.save()`.

---

## 5. Quy Trình 5 Bước Thống Nhất (Bác Sĩ & Điều Dưỡng)

1. **Bước 1 — Chọn đúng cụm đơn giá:** chỉ chọn trong `75` mã giường hợp lệ (kiểm tra dấu chấm `B.7.09.7`, không gõ `B.709.7` hay giường vượt trần).
2. **Bước 2 — Rải đều từ cuối dãy:** ưu tiên giường hoàn toàn trống (`W = 0`) từ `.9, .8, .7` ngược lên; tránh bấm mặc định `.1`.
3. **Bước 3 — Ghép chuẩn cặp nửa ngày (`0,5 + 0,5`):** xuất viện sáng (`0,5`) + nhập/chuyển chiều (`0,5`) trong cùng cụm để đạt `0` đồng xuất toán.
4. **Bước 4 — Xử lý quá tải thật (`2` lớp):** khóa cứng `W ≤ 2` (cấm `W ≥ 3`); giữ `W = 1` cho `K22.NG1`, `K22.NG2`, `K22.NG3` và thẻ `100%`; chỉ ghép ở `K22.NO2` (`80%`, ưu tiên `1 + 0,5`); báo Ban Chủ nhiệm Khoa.
5. **Bước 5 — Rà soát `3` thời điểm chốt:** cuối ngày nhận bệnh, trước `11` giờ ngày xuất viện (ERAS), cuối tuần/cuối tháng trước khi chuyển Phòng Tài chính Kế toán.

**4 nên / 4 tránh:** Rải đều cuối dãy ↔ Không bấm mặc định `.1` · Ghép `0,5 + 0,5` ↔ Không ghép `0,5` vào `1` khi còn giường trống · Quá tải khóa `W ≤ 2` ↔ Cấm `W ≥ 3` · Báo Ban Chủ nhiệm khi vượt trần ↔ Không tạo mã giường ảo.

---

## 6. Lưu Trữ Tài Liệu Trên Google Drive (`KHOA PTDTT`, `vukhuongan@gmail.com`)

- **Báo cáo phân tích (`Zero-PHI`, an toàn chia sẻ):** [`02. BAO CAO PHAN TICH (ZERO-PHI)`](https://drive.google.com/drive/folders/1dIGXCWmF36XEypmCMeqB4kWmyZQ7NEaC) (`...BAO_CAO_QUA_TAI.xlsx`, `Bao_cao_Can_bang_Giuong_benh_Khoa_PTDTT.docx/.pdf`).
- **Hướng dẫn & Tờ nhắc nhanh `1` trang A4 (`Zero-PHI`, an toàn chia sẻ):** [`Huong_dan_Xep_giuong_BHYT`](https://drive.google.com/drive/folders/1FGrrd2EIKn83WWdMpOCBUXioB7BnUH7w) (`Huong_dan_...docx/.pdf`, `To_nhac_nhanh_...docx/.pdf`).
- **Ranh giới dữ liệu thô (`PHI`):** `2` tệp Excel gốc và đã cân bằng được cô lập riêng tại thư mục nội bộ `01. DU LIEU NOI BO (CO PHI)` (`Shared = false`, chỉ chủ sở hữu `vukhuongan@gmail.com`), **tuyệt đối không đưa vào Git `ptdtt-manager`**.

---

## 7. Đề Xuất Lộ Trình Tích Hợp Vào `ptdtt-manager` (Các `FEAT` Tương Lai)

1. **Hiển thị sức chứa & cụm đơn giá trên `js/rooms.js`:** Đọc `data/bed_clusters_bhyt_2026.json` để gắn nhãn cụm (`C1–C5`), số giường thật (`45/15/4/5/6`) và danh sách mã giường chuẩn ngay trên sơ đồ `3 POD / 11 phòng`.
2. **Tiện ích kiểm tra trùng giường BHYT trước khi chốt tháng:** Cho phép tải tệp bảng kê Excel nội bộ xử lý cục bộ (không lưu dữ liệu thô vào Git/log), xuất báo cáo `W`/`X` và đề xuất phân bổ `W ≤ 2` giảm xuất toán.
3. **Cảnh báo mùa cao điểm (`05–08`):** Hiển thị nhắc nhở rà soát giường Cụm 1 (`706–710`) và Cụm 4 (`712`) cùng nhắc hoàn tất xuất viện trước `11` giờ trên Dashboard quản lý.
