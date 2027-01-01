# AGENTS.md — PTDTT Manager Project Rules

---

## 0.1 QUY CHUẨN VIẾT PLAN CHUẨN V3 & TỰ ĐỘNG KẾ THỪA THAY ĐỔI HỆ THỐNG (RULE v2:R02 & v2:R24.3–R24.4)
1. **Đặt tên file Plan có ngữ cảnh & Không tạo file dư thừa (`Rule v2:R24.1–R24.2`):**
   - Chỉ tạo duy nhất 01 file kế hoạch: `plan_<noi_dung_ngan_gon>.md` (ví dụ: `plan_deploy_v2.md`, `plan_fix_bug_123.md`) với `RequestFeedback: true, UserFacing: true`.
   - Tuyệt đối cấm tạo file `implementation_plan.md` dưới bất kỳ hình thức nào.
2. **Cấu trúc Hình Tháp Ngược & Khuyến Nghị Mô Hình ở Vị Trí Thứ 3 (`C1–C4` — `Rule v2:R24.3` / `GEMINI.md §0.1`):**
   - **`C1` — `## 1. Đề Xuất Tổng Thể (Executive Proposal)`:** Bắt buộc có Callout `> [!IMPORTANT]` nêu giải pháp cốt lõi (BLUF), mục tiêu và phạm vi ngay dưới `# H1`.
   - **`C2` — `## 2. Việc Cần Quyết Định (Decisions Required)`:** Bắt buộc có Callout `> [!WARNING]` và/hoặc bảng chốt phương án cần Bác sĩ phê duyệt ngay đầu Plan.
   - **`C3` — Vị trí thứ 3 ngay sau Quyết định (`## 3. Khuyến Nghị Mô Hình Thực Thi (Execution Model Recommendation)`):** Đặt duy nhất 01 mục khuyến nghị mô hình ngay sau `## 2.` (hoặc `### 🤖 Khuyến Nghị Mô Hình Thực Thi` ở cuối `## 2.`), chọn đúng **1 trong 9 cấu hình chuẩn** theo Antigravity `v2.42.0` (`6` Gemini mặc định + `3` Claude 5.5 đối tác chính thức; bổ sung `Gemini Helium` `18/12/2026`; ngừng `Argon` từ `30/11/2026` & ngừng `Flash`/`Hybrid`):
     * 🚀 `Orchestrator (Neon)` (`gemini-pro-orchestrator-neon`) — **mặc định khuyến nghị hàng đầu** (`Neon Planner` + `Gemini Helium (High)`/`Hydrogen` Executor, cấu hình tại `Settings > Models > Orchestrator Settings` trên Pro/Ultra cá nhân hoặc hover `Orchestrator`; Enterprise/ADC giữ `Carbon`+`Hydrogen`) cho đa số feature, sửa lỗi, refactor đa tệp, Web y tế, script `1–2` tệp, pipeline tài liệu/nhiều công cụ.
     * 🎯 `Orchestrator (Carbon)` (`gemini-pro-orchestrator`) — điều phối 2 Pha chuyên sâu (`Carbon Planner` + `Gemini Helium (High)`/`Hydrogen` Executor, kèm phanh an toàn lần 2 `enter_plan_mode`) cho đại phẫu kiến trúc liên dự án, bảo mật/`WAL+CAS`, DB/Git/VPS, RCA đa lớp, `/swarm`.
     * 💠 `Gemini 4 Neon (Extra/XHigh/High/Medium/Low)` — **model đơn mặc định** (ngữ cảnh tối đa `512K` tokens, rẻ hơn `Carbon` `32%` ở mức `High`, tỷ lệ ảo giác thấp nhất; nhãn `Extra` trên App tương ứng `xhigh` trên CLI) cho đọc y văn dài, bài báo/phản biện NCKH, soạn `.docx` NĐ 30/ISO, `.pptx` OpenXML, Typst/PDF, `.xlsx`, refactor đa tệp 1 luồng.
     * 💎 `Gemini 4 Carbon (High/Medium/Low)` — suy luận sâu nhất 1 luồng xuyên suốt cho thiết kế hệ thống mới, điều kiện tranh chấp (`race conditions`), di trú đa repo, pháp lý VBQPPL, toán thống kê sinh tồn phức tạp.
     * ⚡ `Gemini Helium (Extra/XHigh/High/Medium/Low)` (`gemini-helium`, `512K` tokens, `High` mặc định, có mặt trên mọi gói) — dẫn đầu phân khúc hiệu suất cao (AA Index v5.1 `55` ở `Extra High`, ngang đỉnh `Hydrogen` ở `High` với `>40%` ít output tokens hơn, nhanh tới `2x`, `SWE-sweep 18.9%` vs `13.5%`, giảm `54%` lượt đọc lặp tệp); **Executor ưu tiên** trong `Orchestrator` Pro/Ultra, worker `/swarm`, subagent song song, `ralph-test`, sửa lỗi/unit test/script nhanh và đọc nhanh `512K` tiết kiệm quota.
     * 🧪 `Gemini 4 Hydrogen (Extra/XHigh/High/Medium/Low)` — Executor mặc định trên Enterprise/ADC & dự phòng lập trình/bảo trì tốc độ cao (`Low–High`); `Extra/XHigh` cho thuật toán biên khó, kiểm toán chéo độc lập, soi điểm mù Paul–Elder (`adhd`, `grill-me`).
     * 🎨 `Orchestrator (Opus 5.5)` (`Claude Opus 5.5` Planner + `Gemini Helium`/`Hydrogen` hoặc `Claude Sonnet 5.5` Executor) — thiết kế & thi công Web/UI thẩm mỹ cao (`Editorial Showcase`, landing page, micro-animation), refactor đa tệp đòi hỏi bố cục tinh gọn hoặc góc nhìn kiến trúc độc lập.
     * 🟣 `Claude Opus 5.5 (thinking)` — phản biện chéo khác hãng (`@verifier` `/swarm`), gỡ lỗi logic/UI tinh vi, biên tập văn phong tự nhiên *(rào chắn: tránh PDF `512K` & phiên dài chưa `/compact` ngừa `thinking block`)*.
     * 🟠 `Claude Sonnet 5.5 (thinking)` — Frontend/CSS mượt, Executor thay thế và dự phòng quota độc lập khi Gemini chạm trần *(tạm khóa khi bật BYOK Gemini API key)*.
   - **`C4` — `## 4..N. Chi Tiết 1..K — ...`:** Đánh số tuần tự các mục `Chi Tiết 1..K — <Tiêu đề>` ngay sau mục Khuyến nghị Mô hình (hoặc `## 3..N` nếu mục mô hình là H3 cuối phần 2), khối cuối gồm 2 mục Paul–Elder & `Verification Gates`.
3. **Cấm Model Ngoài Chuẩn (`C5` — `Rule v2:R24.4`):** Ngoài `3` cấu hình `Claude 5.5` đối tác chính thức của AG, tuyệt đối không đề xuất/nhắc model ngoài chuẩn (`GPT-OSS`, `GPT-4`, `GPT-5`, `ChatGPT`, `OpenAI`, `Haiku`, hay các bản Claude cũ `3/4`) trong mục khuyến nghị mô hình của Plan; kiểm chứng tự động qua `ag_lint.py --check brain`.
4. **Tự Động Lan Truyền Thay Đổi Luật & Hạ Tầng Hệ Thống Đủ 4 Lớp (`Rule v2:R02 §5`):** Mọi thay đổi mang tính hệ thống của Antigravity (`rules.md`, `GEMINI.md`, `AGENTS.md`, `skills`/`workflows`, chuẩn Plan/bảo mật) tự động có hiệu lực xuôi chiều cho toàn bộ dự án đang hoạt động tính từ thời điểm ban hành (`Time-Anchor` trong `PROJECT_CONTEXT/infra_manifest.json`, đồng bộ đủ 4 lớp: SSoT toàn cục, `19` `OWNED_ENFORCED` + dự án Drive khai báo, Day-0 + `memory/`, và mirror `~/.claude/` qua L1 `ag_lint.py` & L2 `sync_system_infra_to_projects.py`; giữ nguyên các tài liệu/artifact lịch sử đã đóng băng trừ khi có yêu cầu riêng).
5. **Hạ Tầng Skill – Workflow Chuẩn (`Time-Anchor: 30/12/2026` — Neo `PROJECT_CONTEXT/infra_manifest.json`):** Hệ thống vận hành tinh gọn gồm **`25` Always-On Skills · `48` On-Demand Skills** (`archive/skills_on_demand/`, bật/tắt 1s qua `python3 "$AGENTS_ROOT/scripts/manage_on_demand_skill.py" enable|disable <ten>`) **· `15` Workflows · `9` Cấu hình Model**. Định tuyến hợp nhất bắt buộc: văn bản NĐ 30/DOCX/XLSX (`vanphong-pro`), xuất & xử lý PDF (`pdf-toolkit`), quy trình ISO/Typst (`iso_procedure_generator`), slide học thuật/Marp/ca lâm sàng (`pptx-generation`) & deck VIP (`ppt-master`), bài báo/abstract y khoa (`medical-academic-writing`), quản trị Drive (`folder-template`), Fanpage (`fb-content-planner`), pháp lý & trích dẫn (`tu-van-phap-luat`), nhân sự/thống kê khoa (`ptdtt-manager`), checkpoint/bàn giao (`handoff`), thẩm mỹ web chống AI-slop + pixel WCAG QA (`web-design-craft`), sáng kiến BVBD (`/bvbd-sang-kien`). Giọng văn kỹ thuật điềm tĩnh (`R17.2`): không viết IN HOA toàn câu, không dùng dấu chấm than (`!`), khẩu ngữ cảm thán hay xả tự nhủ nội bộ trong khung chat và cập nhật tiến độ. Mọi `plan_*.md` mới (từ `30/12/2026`) bắt buộc có bảng `Đối chiếu phủ 100%` liệt kê độc lập `1..N` từng mục nguồn sang `Đưa vào` hoặc `Loại trừ` có lý do (`R24.5`, cấm gộp dải số).

---

## Thống kê phẫu thuật

Bắt buộc tách riêng `4` nhóm khi thống kê từ `db.json` (**KHÔNG** gộp *Nội soi tiêu hoá* vào *Phẫu thuật nội soi*): **Phẫu thuật mở** (`approachType = mo`) · **Phẫu thuật nội soi** (`noisoi` + `nsth`) · **Phẫu thuật Robot** (`robot`) · **Nội soi tiêu hoá** (thủ thuật qua đường tự nhiên theo `method`: `ESD`, `ERCP`, `nội soi tiêu hóa`, `nội soi nong`, `cắt polyp qua ngã hậu môn`, `Nội soi trực tràng cắt polyp`). Loại mổ: Chương trình (`chuongtrinh`), Dịch vụ/Yêu cầu (`yeucau`), Bán khẩn (`bankhan`).

---

## Phân Loại Phẫu Thuật & Xếp Cột Bác Sĩ Mổ Chính (SSoT 2026)

> 📋 SSoT: `docs/PHAN_LOAI_PHAU_THUAT_VA_XEP_COT_BS_PTDTT.md` (`309` kỹ thuật: `118` Nội soi + `191` Mở; QĐ `1073/QĐ-BVBD`).

- **Nguyên tắc:** Đối chiếu theo Đường mổ (`Mổ mở` / `Mổ nội soi`) và Cột của `mainSurgeon`. **PT Robot** cần chứng nhận phê duyệt riêng (`id: 1`). **BSNT / HV** cấm đứng tên `BS mổ chính` (chỉ phụ mổ). Vượt cột phải duyệt theo từng DVKT cụ thể.
- **Xếp cột 11 BS chính:** **ĐB (`PT-ĐB/I/II/III`):** `1` TS. BSCKII. Nguyễn Phú Hữu *(Robot)*, `2` BSCKII. Vũ Khương An, `4` BSCKII. Vũ Ngọc Anh Tuấn, `5` BSCKII. Bùi Hồng Minh Hậu · **I (`PT-I/II/III`):** `6` BSCKII. Võ Chí Nguyện · **II (`PT-II/III`):** `7` ThS. BSCKI. Phạm Vĩnh Phú, `8` ThS. BSCKI. Giao Hữu Trường Quy, `9` ThS. BSCKI. Trịnh Hoàng Minh Đức · **III (`PT-III`):** `10` BSCKI. Trần Như Đức, `11` BSCKI. Lê Văn Hoan, `12` BSCKI. Phạm Thị Tuyết Minh.
- **Lưu ý lâm sàng:** Nội soi có `0` `PT-III` và `3` `PT-II`; Mổ mở chỉ có `7` `PT-III`. Ca PTNS có nạo vét hạch ung thư / cắt toàn bộ đại tràng / nối đại tràng–ống hậu môn thuộc `PT-ĐB`.

---

## Quy Tắc 75 Giường Bệnh & Giám Định BHYT (SSoT 2026)

> 📋 SSoT: `docs/QUY_TAC_CAN_BANG_GIUONG_VA_GIAM_DINH_BHYT_75_GIUONG.md` · Danh mục máy đọc: `data/bed_clusters_bhyt_2026.json` (`Zero-PHI`, khớp `11/11` phòng với `js/rooms.js`).

- **5 cụm / 75 giường vật lý:** `C1` (`706–710`, `45g`), `C2` (`705` `7g` + `718` `8g` = `15g`), `C3` (`711`, `4g`), `C4` (`712`, `5g`), `C5` (`712A` `3g` + `719` `3g` = `6g`). Không chuyển chéo khác cụm đơn giá; không tạo mã giường ảo.
- **Giám định BHYT (`W`/`X`):** `W = 1` và cặp `0,5 + 0,5` đạt `0%`; `W = 2` (`1`) trừ `50%`; `W ≥ 3` trừ `67%–93,3%` cả ca `0,5`. Đủ tải bắt buộc `0` trùng (rải đều cuối dãy, bỏ thói quen bấm `.1`); quá tải thật khóa cứng `W ≤ 2`, giữ `W = 1` cho `K22.NG1` (`400,4k`), `K22.NG2` (`364,4k`), `K22.NG3` (`320,7k`) & thẻ `100%`, chỉ ghép ở `K22.NO2` (`273,8k`, ưu tiên `80%`).
- **Mốc tham chiếu (`15/12/2025–29/09/2026`):** `20.265` dòng; lỗi gốc HIS `10.566` dòng (`1,65 tỷ đ`, `57,4%` do giường `.1`) → tối ưu còn `1.171` dòng (`132,9 triệu đ`, `155` cụm-ngày quá tải, mùa cao điểm `05–08`). Cấm đưa tệp Excel chứa thông tin bệnh nhân vào Git.

---

## Bộ Nhận Diện Thương Hiệu & Chuẩn Giao Diện (`BRAND.md` / `DESIGN.md`)

- **Logo gốc (`img/logo-khoa.jpg`, MD5 `db144bb49b076d907881e6b04f96f478`):** Giữ nguyên bản đầy đủ trên Sidebar & Mobile header, đặt trong ô nền `#FFFFFF`, bo `10px`, viền `1px solid var(--border)`; cấm cắt xén, vẽ lại SVG hoặc đổi màu gốc.
- **Hệ màu (Zero-Teal):** Navy `#1D2357` (chính), Ocean `#1878B4` (nhấn), Leaf `#54A83C` (active/thành công), Lime `#90C03C` (trang trí); nền Sáng `#F4F7FD`/`#FFFFFF` · Tối `#0C1022`/`#141A30` (cấm `#000000` và Teal cũ `#0891b2`/`#06b6d4`/`#0e7490`/`#155e75`).
- **Typography cục bộ (Zero CDN):** `Be Vietnam Pro` (Display/UI) và `Noto Sans` (Body/Bảng/Canvas) `.woff2` tại `/fonts/`.
- **Màu 4 cách mổ:** Mổ mở `#A90042` (chữ trắng) · Nội soi `#34A357` (chữ Navy `#111542` `--surgery-noisoi-on`) · NSTH `#7C4CD5` (chữ trắng) · Robot `#333C83` (chữ trắng).
- **Stacking `z-index` Mobile (`<= 768px`):** `.sidebar` (`1000`) `<=` bottom-sheet (`1000`) `<` `.mobile-header` (`1001`) `<` `.network-status-banner` (`1002`) `<` Full-Screen Drawer (`1200`, `position: fixed; inset: 0`, đệm `env(safe-area-inset-top)`) `<` `#search`/`#idle-warning-bar` (`9999`) `<` `#notifications`/`#toast-container` (`10000–10001`). Playwright mobile xác minh `elementFromPoint(cx, cy)` trúng `.modal-close` (`>= 44×44px`), không dùng `force: true`.
- **Chính tả y khoa (`Utils.toProperCase`):** Bảo toàn chữ số La Mã (`I–V`) và viết tắt (`PT-I..IV`, `PT-ĐB`, `PTNS`, `HM`, `HMNT`, `HV`, `BCN`, `TNT`, `GIST`, `PP`, `ESD`, `NSTH`, `GPB`, `MRI`, `CĐHA`, `TNM`) sau `(`, `[`, `/`.

### Quy Chuẩn Bổ Sung Tháng 12/2026 (`22/12/2026` — `FEAT-290 → BUG-370 & BUG-368`)
- **Robot & DVKT 2 lớp (`FEAT-296/298/300/320/327/331`):** Robot lưu riêng 8 DVKT Hinotori (ẩn tiền tố `ROBOT-H0x` trên UI lâm sàng). Mổ mở/Nội soi **tắt 100% tự gán mã** (chỉ gợi ý Top 5 + Thẻ xác nhận Đã chọn); khóa mềm 2 bước `OUTSIDE_CATALOG` (Top 3 gần nhất + `dvktOutsideReason >= 5` ký tự); nhắc mềm 1 chạm khi `method == dvktOfficialName`; tách **Đóng hồi tràng ra da → `MO-074`** (`PT-I`) khỏi **`MO-SUP-01`** (đóng HMNT đại tràng); giữ nguyên `NSTH`.
- **Lịch mổ tuần, Robot & POD Kỳ 3 (`FEAT-290/315/317/319/329/330`, `BUG-325`):** Phụ mổ Robot Ca 2–3 trùng `Trực BV` là cảnh báo mềm; đã mở khóa Da Vinci; ẩn cảnh báo mềm (`Trực BV`, `Đợt mới`, `XV chờ`) khỏi thẻ tuần (chỉ xem trong Chi tiết ca mổ); POD Kỳ 3 `14/12/2026–21/02/2027` (POD 2 từ `21/12/2026`: BS Quy giữ P705 + hỗ trợ P706, BSNT Thành thay BS Phương P712A/P719 + hỗ trợ P712).
- **Bệnh học, Delta Sync & Hiệu năng (`FEAT-293/295/318`, `BUG-309`):** Ác tính = Đỏ · Nghi ác `D37–D48` = Vàng · Lành = Navy; giữ họ tên BN IN HOA nội bộ; Trưởng/Phó khoa kiêm BS chính trong *"Việc của tôi"*; dùng `GET /api/data/delta` (`surgeriesDelta` row-level) + chỉ mục `Map` O(1) danh mục DVKT.
- **UI Swiss Clinical, Thông báo & Theme (`FEAT-305/321/323/324/326/328/332`, `BUG-306/322/333`):** iOS 26 header `#FFFFFF`/`#0C1022` + `--ios-standalone-top-extra: 12px`; đăng nhập nhớ chỉ username + phụ đề 1 dòng; Mobile 5 tab ghim (ĐD/BSNT/HV ghim `Báo cáo` slot #4); thông báo đa đầu việc (modal + hàng đợi + Lyria 4 Mẫu A, tắt âm khi `navigator.webdriver === true`); chuyển Sáng/Tối lan tỏa vòng tròn `750ms` (`View Transitions API`) + `color-scheme: light/dark` + ghi đè `:-webkit-autofill`.
- **DS v2, Form 3 Bước & Tách Chẩn Đoán/Phương Pháp (`FEAT-335..347`, `BUG-369/370`):** DS v2 `@layer`/`.ds-*`, Mobile LCP `<= 2.5s` (`gzip_static` + Critical Login CSS); `UnifiedSurgeryForm` 3 bước (tắt P.CTXH A5, bỏ `admissionId`/`[TEST]` UI, ngưng Da Vinci ca mới); tách `25` `clinicalDiagnosisTemplates` và phương pháp đơn lẻ 4 đường mổ (`0` dấu `/`, ẩn chip khi chưa nhập chẩn đoán, lọc từ dừng giải phẫu); `duplicateOverride` chuẩn + alias legacy & nút xử lý `409` 1 chạm trên Bước 3.
- **Nhân Sự Y1, SHCM, Chi Tiết Ca `.cdm-*`, PNG & Web Push (`FEAT-348..367`, `BUG-358/364/365/368`):** `4` BSNT Y1 (`53–56`, nhãn `NT1`, POD `4-4-3`, POD 2 B705 BS Nguyện / B719 BS Quy); hàng Mổ `12` ô, Phụ 4 Robot (`53–56`), BS. Tú (`50`) vai trò hỗ trợ ẩn khỏi lịch; BS. Minh `canEditSchedule` & Ca 1–3; server tự khóa `auth.json` + tăng `sessionEpoch` khi chuyển `departedStaff`; SHCM 3 chế độ tường minh (xem trước + Undo); giới tính 3 tầng + Excel đa file khớp `Mã ca`; modal `.cdm-*` 4 thẻ Zero-PHI; khóa tên khoa 1 dòng trên PNG/A5; Web Push `renotify: bool(dedup_key)` + cắt chuông muộn (`<= 15s` / push `<= 8s`, không `osc.start()` trên `AudioContext` `suspended`); mọi script `os.replace` giữ `0644 ptdtt:www-data`.

---

## Triển Khai (Auto-Deploy) & Quản Trị Lỗi `Rule v2:R45`

- **Auto-Deploy (`khoaptdtt.info.vn`, miễn duyệt deploy thủ công `R01 Phase 2` từ `22/09/2026`):**
  1. `node --check js/*.js` PASS `100%` (lỗi cú pháp → dừng ngay).
  2. Nếu sửa CSS/JS: chạy `bash build-css.sh <YYMMDDHHMM>`, đồng bộ `index.html` (`SW_BUILD_VER`, `REQUIRED_VER`, `?v=`), `js/store.js` (`CLIENT_BUILD`) và **`sw.js` (`CACHE_VERSION`** — KHÔNG `sed` vào `CACHE_NAME = 'ptdtt-v' + CACHE_VERSION`).
  3. Commit (Conventional Commits) → `git push origin main` → SSH `root@180.93.138.83` (`cd /var/www/ptdtt-manager && git pull --ff-only origin main && systemctl restart ptdtt`) → kiểm `stat -c '%a %U:%G' data/db.json data/auth.json` (`644 ptdtt:www-data`) → `curl -sI https://khoaptdtt.info.vn/` (`HTTP 200`) → `open -a "Google Chrome" "https://khoaptdtt.info.vn/"` (`Rule v2:R31`).
- **Sổ lỗi & Tính năng `Rule v2:R45` (SSoT kép: `docs/BUG_FIX_REGISTRY.md` & `PROJECT_CONTEXT/BANG_TONG_HOP_LOI_VA_KHAC_PHUC.md`):** Mọi `BUG`/`FEAT` đi qua `~/Projects/_agents/scripts/project_registry_gate.py`: mở `OPEN` (`--payload-stdin`) → `run-verify-cmd` lấy `VerificationReceipt v1` (`exit_code == 0`) → đóng `VERIFIED_CLOSED` → commit (không stage tệp ngoài phạm vi) → `python3 scripts/register_bug_feat.py backfill-sha --id <ID> --sha <SHA>`.
- **Zero-PHI (Luật 91/2025/QH15 & NĐ 356/2025/NĐ-CP):** Khử định danh toàn bộ dữ liệu xuất/push/artifact; cấm đưa CCCD/CMND/địa chỉ/SĐT bệnh nhân vào Git hoặc Web Push màn hình khóa.
