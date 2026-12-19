# DESIGN.md — PTDTT Manager Design System (v2 — Kết hợp A + B)

> Canonical design language and token specification for **PTDTT Manager** (`khoaptdtt.info.vn`).  
> **v2.0 (13/12/2026 — FEAT-321):** Upgraded by BSCKII. Vũ Khương An to **Track 1: Swiss Clinical Operate** with restrained **Editorial Login & Dashboard** accents and strict Anti-Slop compliance (`floor = 0`, `reflex = 0`).  
> **v2.1 (19/12/2026 — FEAT-335):** Bổ sung nền tảng **Design System v2 (Kết hợp A + B)** cô lập bằng CSS `@layer` (`tokens, layout, components`) và tiền tố `.ds-*` trong `css/ds/`: **Hướng A (Clinical Precision)** cho bảng lịch sắc gọn `1px` hairline `tabular-nums` + **Hướng B (Calm Ward)** cho biểu mẫu Stepper 3 bước, chế độ Sửa mở khóa cả 3 tab và Bottom-Sheet di động `48px`. Master brand reference: `docs/brand/BRAND.md`.

---

## 1. Identity & Logo System (Immutable)

- **Master Source File:** `z7671210353977_f44e88d91f47e3616ae9e99a5b74ebb8.jpg` (Google Drive: `.../06. WEB APP/3. LOGO KHOA/`)
- **Canonical Web Asset:** `img/logo-khoa.jpg` (MD5: `db144bb49b076d907881e6b04f96f478`)
- **Dimensions:** `480 × 480 px`, JFIF JPEG, baseline RGB.
- **Rule:** Always render the **complete department logo** ("BINH DAN HOSPITAL" & "COLORECTAL SURGERY DEPARTMENT") in the sidebar (`.logo-icon img`), mobile header (`.mobile-header-logo`), and login identity pane. Never crop into `logo-mark` or `logo-symbol` in app UI.
- **Container Styling:**
  - **Sidebar:** `44 × 44 px`, solid `#FFFFFF` plate, `border-radius: 10px`, `box-shadow: 0 0 0 1px var(--border-default)`, centered with `object-fit: contain`.
  - **Editorial Login Pane:** `10px` white `#FFFFFF` squircle (or `120 px` white plate, `16px` radius) inside the Navy `#1D2357` (Dark `#13192E`) left column.
  - **Dark Mode (`#0C1022`):** Keep the `#FFFFFF` squircle plate. Never place the logo directly on a dark surface.

---

## 2. Color Palette & 2-Layer Surface Architecture

All semantic pairs and WCAG 2.1 AA thresholds (`>= 4.5:1` for body text, `>= 3.0:1` for borders and non-text UI graphics) are enforced across both Light and OR Dark Mode.

### Core Brand Colors (Locked)

| Swatch | Token | Hex | Role | WCAG Contrast |
|---|---|---|---|---|
| Navy | `navy-900` | `#1D2357` | Primary brand identity, solid primary fills, headings, mobile `.page-header` | `14.68:1` on light |
| Ocean | `ocean-600` | `#1878B4` | Secondary accent, focus ring, informational highlights | `4.79:1` on light |
| Leaf | `leaf-500` | `#54A83C` | Active nav indicator (`3px` bar), decorative accent (`leaf-700` `#316A20` for text) | `2.98:1` graphic / `6.54:1` text |
| Lime | `lime-400` | `#90C03C` | Decorative logo accent only (never body text) | Decorative only |

### 2-Layer Surface & Semantic Tokens (Zero Decorative Gradients — `F08 = 0`)

| Token | Light Theme (`:root`) | Dark Theme (`[data-theme="dark"]`) | Purpose |
|---|---|---|---|
| `--surface-canvas` / `--bg-primary` | `#F7F9FC` | `#0C1022` (`rgb(12, 16, 34)`) | App canvas (locked OR Dark Mode) |
| `--surface-card` / `--bg-secondary` | `#FFFFFF` | `#13192E` | Top-level cards, sidebar, modals, drawers |
| `--surface-subtle` / `--surface-3` | `#F1F5F9` | `#1A223D` | Segmented trays, table hover, interactive chips |
| `--border-default` / `--border` | `#E2E8F0` | `#242E4F` | Primary `1px` card hairlines and dividers |
| `--border-subtle` | `#EDF2F7` | `#1B2340` | Inner horizontal row & list dividers |
| `--border-strong` | `#CBD5E1` | `#3B4975` | Active controls, focused inputs, chip borders |
| `--text-primary` | `#262D40` | `#EEF1FB` | Primary body copy |
| `--text-heading` | `#1D2357` | `#FFFFFF` | Display headings and section titles |
| `--text-muted` | `#697082` | `#97A0B7` | Subtitles, metadata, helper copy |
| `--primary` | `#1D2357` | `#B2C1FD` | Brand text & active icons |
| `--primary-fill` | `#1D2357` | `#5867C0` | Solid primary buttons & mobile header fill |
| `--on-primary` | `#FFFFFF` | `#FFFFFF` | Text/icons on `--primary-fill` |
| `--primary-soft` | `rgba(29, 35, 87, 0.08)` | `rgba(178, 193, 253, 0.12)` | Active navigation & subtle callout tint |
| `--focus-ring` | `#1878B4` | `#96CBF5` | Keyboard focus ring (`2px solid`) |

- **Zero Decorative Gradients (`F08 = 0`):** All `--gradient-*` decorative backgrounds on cards, KPI tiles, login backdrops, banners, and buttons are eliminated in favor of flat, crisp solid fills.
- **Chart Palette (`--chart-1`..`--chart-6`):** Synchronized clinical series across Light and Dark `#0C1022` canvases without neon or rainbow washes.

### Surgical Approach Classification (Immutable)

| Approach | CSS Prefix | Light Pill Bg / Text | Solid Fill & Text-on-Bg |
|---|---|---|---|
| **Mổ mở** | `--surgery-mo-*` | `#FFE6E8` / `#830031` | `#FFFFFF` on `#A90042` |
| **Nội soi** | `--surgery-noisoi-*` | `#DEF4E1` / `#005423` | **`#111542` Navy** on `#34A357` |
| **NSTH** | `--surgery-nsth-*` | `#EEE9FF` / `#4F2494` | `#FFFFFF` on `#7C4CD5` |
| **Robot** | `--surgery-robot-*` | `#E7ECFF` / `#333C83` | `#FFFFFF` on `#333C83` |

---

## 3. Elevation, Radius & Nesting Discipline

- **Border Radius Scale:**
  - Top-level Cards & Modals: `10px` – `12px`
  - Logo Squircle: `10px`
  - Inputs, Selects, Buttons & Segmented Tabs: `8px`
  - Badges & Status Pills: `9999px` (compact `22px`–`24px` height, `1px` border)
- **Elevation & Shadow Cap (`R02 = 0`):**
  - **Top-level Cards:** `1px solid var(--border-default)` hairline + micro-shadow `--shadow-card`:
    - Light: `0 1px 2px rgba(17, 21, 66, 0.05)`
    - Dark: `0 1px 2px rgba(0, 0, 0, 0.35)`
  - **Floating Overlays (Modals, Drawers, Popovers, Search, Notifications, Toasts, Onboarding):** `--shadow-float`: `0 10px 20px -4px rgba(17, 21, 66, 0.12), 0 2px 6px -1px rgba(17, 21, 66, 0.06)` (maximum blur `<= 20px`; never `>= 24px` or `>= 32px`).
  - **Zero Glow Shadows:** `--shadow-glow-primary: none; --shadow-glow-accent: none;`.
- **Anti-Nesting Contract (`R03 = 0` — No Card-in-Card):**
  - Never nest a `*-card` container inside another `*-card`.
  - Group internal sections (such as 2-layer DVKT forms and approval drawers) using `1px` horizontal dividers (`var(--border-subtle)`) and `.callout-bar` blocks (subtle tint + `3px` left accent stripe, no 4-sided nested border box).

---

## 4. Typography System (100% Local WOFF2, Zero External CDN)

| Role | CSS Token | Font Family & Local Assets | Usage |
|---|---|---|---|
| **Display & Headings** | `--font-display` | `'Be Vietnam Pro', system-ui, -apple-system, sans-serif` (`/fonts/be-vietnam-pro-*.woff2`, 400–700) | `h1–h6`, `.page-title`, Editorial login & masthead titles, `.btn`, `.nav-item`, `.modal-title` |
| **Body & Clinical UI** | `--font-body` | `'Noto Sans', 'Be Vietnam Pro', system-ui, sans-serif` (`/fonts/noto-sans-*.woff2`, 400–700) | Body text, tables, forms, Canvas charts, exported reports |
| **Monospace Codes** | `--font-mono` | `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace` (`/fonts/jetbrains-mono-{400,700}-normal.woff2`, OFL 1.1) | DVKT codes (`PTNS-SUP-01`, `MO-SUP-01`), surgical case IDs, Robot IDs, build tags |

- **Minimum Size Floor:** `>= 12px` (`>= 0.8rem` on `15px` root `html`) everywhere across all `css/*.css` files; mobile form inputs `>= 16px` to prevent iOS Safari auto-zoom.
- **Tabular Numerals (`F09 = 0`):** Enforce `font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;` on `.tnum`, `table td`, `.stat-value`, `.kpi-value`, `.dvkt-code`, `.case-code`, `.pill-count`, dates (`dd/mm/yyyy`), clock displays, and ages.
- **Sentence-Case Discipline (`R01 = 0`):** Use clean sentence-case labels across headers and eyebrows; avoid wide-tracked uppercase labels (`letter-spacing` must stay `< 0.08em` / `< 1.2px`).

---

## 5. Iconography, Editorial Accents & Clinical Patterns

- **1.75px Local SVG Icon System (`js/icons.js`, `F07 = 0`):**
  - Provide internal `1.75px` stroke SVGs (`PTDTTIcons.svg(name, size)`, `stroke="currentColor"`, `aria-hidden="true"`) with zero external icon CDN.
  - Zero emojis inside headings (`h1–h4`), `<button>`, or `<a>` links (including `huong_dan_bao_cao.html` and Surgery Stats Table 1).
  - **Explicit Exemptions:**
    1. 14 Duotone medical sidebar icons (`FEAT-237`).
    2. Warm birthday celebration icon inside `.birthday-banner` (`<span>`/`<div>` only, never heading/button).
    3. Safety conflict indicators (`🛑`/`⚠`) inside `.schedule-conflict-banner` and Robot certification marker (`🤖`) inside `.staff-table` data cells (`FEAT-255`/`FEAT-283`).
- **Editorial Login & Dashboard Accents:**
  - **Login (`>= 900px`):** 2-column asymmetric Editorial shell (`1.1fr / 0.9fr`, `1px` border + `--shadow-card`): solid Navy `#1D2357` (Dark `#13192E` with `#242E4F` border) left identity pane + clean white/dark right form. Collapses on mobile (`<= 899px`) so all inputs and the primary submit button fit in the first screen (`<= 844px`).
  - **Dashboard:** Editorial Masthead (`Be Vietnam Pro` + duty date & `tabular-nums` clock + `1px` bottom rule), flat 4-metric strip separated by `1px` hairlines (`2×2` grid on mobile), and `65% / 35%` (`minmax(0, 1.85fr) minmax(320px, 1fr)`) asymmetric CSS Grid directly on `#dashboard-page` (preserving direct-child DOM selectors for `FEAT-235`/`FEAT-294`/`FEAT-295`).
- **Swiss Clinical Operate Controls & States:**
  - **Segmented Control (`.segmented-control`):** Flat `1px`-bordered filter tray; active segment uses elevated `#FFFFFF` (Dark `#1F2947`) with crisp hairline border.
  - **Academic Tables & Drill-Down Chips:** Sticky `1px` bottom-bordered headers, zero redundant vertical borders, right-aligned `tabular-nums`, and tactile `1px`-bordered interactive chip buttons (`>= 44px` tap height on mobile) for drill-down count cells (e.g., `TỔNG CA` in Surgery Stats Table 1).
  - **Unified Async States (`js/utils.js`):** `Utils.renderSkeleton` (CLS-safe loading), `Utils.renderEmptyState` (`1px` dashed container + `1.75px` SVG + next action), and `Utils.renderErrorState` (clear message + `>= 44px` mobile retry button).

---

## 6. Navigation Architecture (Desktop Sidebar & Mobile 5-Tab + "Khác")

- **Desktop Sidebar:**
  - Preserves exact 14 `.nav-item` DOM order and 14 Duotone icons, grouped visually by `1px` `.sidebar-nav-divider` rules:
    1. *Lâm sàng hàng ngày:* `Tổng quan` → `Phòng bệnh`
    2. *Trực & Nhân sự:* `Báo cáo` → `Nhân sự`
    3. *Kế hoạch, Thống kê & Khoa học:* `Kế hoạch` → `Nghiên cứu KH`
  - Active item uses `3px` left accent bar and `--primary-soft`; collapses to `72px` at `769–1024px` (`BUG-174`).
- **Mobile Bottom Navigation (`<= 768px`):**
  - Pinned to **5 core tabs + 6th `"Khác"` (`#nav-mobile-more`)** button (`>= 44 × 44 px` touch targets; `#nav-mobile-more` lights `.active` whenever a secondary page is active):
    - **Slot 1:** `Tổng quan` (`dashboard`)
    - **Slot 2:** `Lịch mổ tuần` (`surgery`)
    - **Slot 3:** `Điều phối Robot` (`robot-schedule`)
    - **Slot 4 (Role & RBAC Auto-Swap, `FEAT-323`):** `Duyệt mổ khoa` (`surgery-approval`) for Ban Chủ nhiệm & Bác sĩ chính when `showApproval === true`; automatically pins **`Báo cáo`** (`reports`) for Điều dưỡng, Điều dưỡng trưởng, BSNT và Bác sĩ học viên (moving `Duyệt mổ khoa` into `#nav-mobile-more` when feature-visible) or whenever `showApproval === false`
    - **Slot 5:** `Phân công tuần` (`schedule`)
    - **Slot 6:** `"Khác"` (`#nav-mobile-more`) → opens `App.openMobileMoreNavSheet()` safe-area bottom sheet listing remaining RBAC-permitted modules (`Phòng bệnh`, `Báo cáo` [if unpinned], `Theo dõi NV`, `Nhân sự`, `Kế hoạch`, `Thống kê PT` [Admin], `Sinh hoạt chuyên môn`, `Hội nghị`, `Nghiên cứu KH` [Admin]).
- **Mobile Page Header (`<= 768px`, `BUG-240`):** Solid Navy `--primary-fill` (`#1D2357`) band (`<= 80px` height, no gradient) with white `#FFFFFF` `.page-title` (`14.68:1` contrast).

---

## 7. Motion, Overflow, Focus & iOS Safe-Area Contract (`60fps`, `BUG-202`)

- **Motion (`F02 = 0`):**
  - **Zero `transition: all`.** Every transition declares explicit properties (`background-color`, `border-color`, `color`, `opacity`, `transform`, `box-shadow`).
  - Standard curve & duration: `--ease-clinical: cubic-bezier(0.22, 1, 0.36, 1)`, `--transition-fast: 140ms var(--ease-clinical)`, `--transition-normal: 180ms var(--ease-clinical)` (`120–180ms` range).
  - **Reduced Motion (`F05 = 0`):** Exactly **one** `@media (prefers-reduced-motion: reduce)` block centralized in `css/base.css`.
- **Overflow & Focus (`F03 = 0`, `F04 = 0`):**
  - Zero `100vw` and zero `overflow-x: hidden` on `html`, `body`, or `*-body` containers — use `overflow-x: clip` and `100%` width minus `var(--safe-left/right)` so `position: sticky` and iOS WebKit drawers behave cleanly.
  - Global keyboard focus: `:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }`.
- **Z-Index Elevation Scale & iOS Drawer Safe-Area (`BUG-202`, `BUG-206`):**
  - `100` (Desktop `.sidebar`) → `1000` (Mobile bottom `.sidebar` & bottom-sheet `.modal-overlay`) → `1001` (Fixed `.mobile-header`) → `1002` (`.network-status-banner`) → `1200` (Full-screen Case Drawer `#modal-overlay.sap-drawer-overlay.active`, Desktop `width: min(1560px, 96vw) !important`, `grid-template-columns: clamp(385px, 28.5vw, 420px) minmax(0, 1fr)`) → `9999` (Global Search & `#idle-warning-bar`) → `10000–10001` (Notifications, Toasts & Confirm Dialogs).
  - Full-screen mobile drawers lock to `position: fixed; inset: 0; height: 100%; max-height: 100%` (never raw `100dvh`), honoring `env(safe-area-inset-top/right/bottom/left, 0px)` and keeping close controls `>= 44 × 44 px` unobstructed.

---

## 8. Design System v2 — Kết hợp A + B (`FEAT-335`, Cô lập `@layer` & `.ds-*`)

Nền tảng CSS mới được nạp ngay sau `css/variables.css` trong `build-css.sh` và đóng gói vào `css/app.bundle.css`, nhưng **không làm thay đổi bất kỳ pixel nào** của 17 màn hình hiện hữu nhờ hai lớp bảo vệ: (1) khai báo bên trong `@layer tokens, layout, components;` (độ ưu tiên thấp hơn CSS cũ không bọc `@layer`), và (2) tiền tố lớp `.ds-*` độc lập.

### A. Cấu trúc 4 tệp nền tảng (`css/ds/`)

| Tệp | `@layer` | Vai trò chính |
|---|---|---|
| `css/ds/tokens.css` | `tokens` | Kế thừa biến từ `css/tokens.css` & `css/variables.css`; Navy `#1D2357`, Dark Mode phòng mổ `#0C1022`, Zero-Teal, `color-scheme: light/dark`, 4 màu đường mổ chuẩn AA (`#A90042`/`#FFFFFF`, `#34A357`/`#111542`, `#7C4CD5`/`#FFFFFF`, `#333C83`/`#FFFFFF`), `--app-vh`, thang touch `44/48/52px`. |
| `css/ds/layout.css` | `layout` | **Hướng A (Clinical Precision):** `.ds-page`, `.ds-board-head`, `.ds-kpis`, `.ds-kpi-tile`, `.ds-table-wrap`, `.ds-table` (hairline `1px`, sticky header, `tabular-nums`, cột số `.is-num`). **Hướng B (Calm Ward):** `.ds-sheet-overlay`, `.ds-sheet` (`-head`, `-body`, `-foot`, `.ds-foot-group`) — Bottom-Sheet di động bám `window.visualViewport` (`--app-vh`) và safe-area iOS. |
| `css/ds/components.css` | `components` | `.ds-btn` **3 kiểu × 3 cỡ** (`primary`, `secondary`, `ghost` × `sm >= 44px`, `md >= 48px`, `lg >= 52px`, kèm `warn`/`danger`/`icon`), `.ds-badge` (trạng thái + 4 đường mổ + 4 tính chất lịch mổ), `.ds-field`/`.ds-input`/`.ds-textarea`/`.ds-select` (chống iOS autofill & auto-zoom `>= 16px`), `.ds-seg`, `.ds-chip`, `.ds-switch-tile`, `.ds-banner`, `.ds-panel`, `.ds-toast`, `:focus-visible`, và `prefers-reduced-motion` khoanh vùng `.ds-*`. |
| `css/ds/surgery-form.css` | `components` | Thành phần chuyên dụng biểu mẫu lịch mổ thống nhất: `.ds-stepper` / `.ds-step-btn` (Thêm mới: khóa tuần tự 3 bước; **Sửa ca: mở khóa cả 3 tab**), `.ds-group`, `.ds-row-patient`, `.ds-day-grid` (**7 cột Desktop / 4 cột Mobile `>= 48px`**), `.ds-age-pill`, `.ds-robot-drawer`, `.ds-capacity-meter`, `.ds-dvkt-list`/`.ds-dvkt-opt`, `.ds-dur-bar`, `.ds-doc-box`/`.ds-doc-grid`/`.ds-doc-tile`. |

### B. Ràng buộc cứng bắt buộc (kiểm định bởi `tests/test_ds_v2_contract.py`)

- `0` `!important` trong toàn bộ `css/ds/*.css`.
- `0` mã màu `hex`/`rgb()`/`hsl()` ngoài `css/ds/tokens.css`.
- `0` `transition: all`, `0` `100vw`, `0` `overflow-x: hidden`.
- `0` màu Teal cấm (`#0891b2`, `#0d9488`).
- Giữ `>= 44px` vùng chạm tối thiểu cho `sm`/chip và `>= 48px` cho nút chính, input, stepper, ô ngày và tile bác sĩ.
- Cỡ chữ tối thiểu `>= 0.8rem` (`12px` trên gốc `15px`); ô nhập mobile `>= 16px` chống Safari tự phóng to.
