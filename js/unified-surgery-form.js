/**
 * PTDTT Manager — Unified Surgery Form (Design System v2, .ds-*)
 * Production-ready staging module for Làn 2 / Làn 3 integration.
 *
 * Key guarantees:
 * - Zero [TEST] / sandbox UI (silently filters out isTestSandboxCase === true).
 * - Zero admissionId (Số nhập viện) field or duplicate check by admissionId.
 * - Zero robotCaseSlot (Ca 1/2/3) restriction lifted for Robot: Ca 1/2/3 selector restored in Step 1 (Hinotori only, <= 6/day, 2 ORs/slot, zero Da Vinci for new cases; Ca 1 syncs isFirstCase = true).
 * - Zero auto-open/print P.CTXH (A5) switch after save.
 * - Zero genericDvktQuickDetails 1-tap block after DVKT selection.
 * - Add mode: 3-step sequential locked stepper.
 * - Edit mode: 3-step stepper with ALL 3 tab steps unlocked; Save buttons visible on all 3 steps;
 *   clicking Save with missing data in another step auto-jumps to that step and displays inline error.
 * - Atomic save via injected opts.onSave, Store.saveSurgeryAtomic, or fetch POST/PATCH /api/surgeries.
 */
(function (global) {
    'use strict';

    // Browser top-level `const` bindings (Store, Auth, App, SurgeryPage, ...) live in the
    // Global Lexical Environment and are NOT properties of `window` — resolve lexically first!
    function _Store() { return (typeof Store !== 'undefined' ? Store : null) || global.Store || null; }
    function _Auth() { return (typeof Auth !== 'undefined' ? Auth : null) || global.Auth || null; }
    function _App() { return (typeof App !== 'undefined' ? App : null) || global.App || null; }
    function _SurgeryPage() { return (typeof SurgeryPage !== 'undefined' ? SurgeryPage : null) || global.SurgeryPage || null; }
    function _SchedulePage() { return (typeof SchedulePage !== 'undefined' ? SchedulePage : null) || global.SchedulePage || null; }
    function _SurgeryApprovalPage() { return (typeof SurgeryApprovalPage !== 'undefined' ? SurgeryApprovalPage : null) || global.SurgeryApprovalPage || null; }
    function _RobotSchedulePage() { return (typeof RobotSchedulePage !== 'undefined' ? RobotSchedulePage : null) || global.RobotSchedulePage || null; }
    function _Toast() { return (typeof Toast !== 'undefined' ? Toast : null) || global.Toast || null; }

    var WARD_ROOMS = [
        'B705', 'B706', 'B707', 'B708', 'B709', 'B710',
        'B711', 'B712', 'B712A', 'B718', 'B719', 'Ngoại trú'
    ];

    var ROBOT_SLOTS = ['Ca 1', 'Ca 2', 'Ca 3'];
    var ROBOT_SLOT_META = {
        'Ca 1': { time: '08:00', sub: 'Ca đầu tiên' },
        'Ca 2': { time: '11:00', sub: 'Ca giữa' },
        'Ca 3': { time: '14:00', sub: 'Ca chiều' }
    };

    var DAY_LABELS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];

    // Priority surgeon per day-of-week index (0=Mon .. 6=Sun), matching js/surgery.js PRIORITY_DOCTOR_BY_DAY
    var PRIORITY_DOC_BY_WEEK_IDX = [1, 4, 2, 1, 5, null, null];

    var DURATION_CHIPS = {
        nsth: [15, 30, 45, 60],
        mo: [45, 60, 90, 120, 150, 180, 240],
        noisoi: [45, 60, 90, 120, 150, 180, 240],
        robot: [120, 150, 180, 210, 240, 300]
    };

    // Certified Robot Hinotori main surgeons (IDs match data/db.json)
    var ROBOT_CERTIFIED_MAIN_IDS = [1];      // Hiện hành: chỉ TS. BSCKII. Nguyễn Phú Hữu
    var ROBOT_EXPANSION_MAIN_IDS = [1, 2, 5]; // Cấu hình mở rộng sẵn: + BSCKII. Vũ Khương An, BSCKII. Bùi Hồng Minh Hậu

    // Robot assistant slot pools (IDs verified against data/db.json)
    // Note: in db.json: 10 = BSCKI Trần Như Đức, 11 = BSCKI Lê Văn Hoan, 12 = BSCKI Phạm Thị Tuyết Minh, 46 = BSNT Nguyễn Ngọc Minh Khôi
    var ROBOT_ASSIST_SLOT_POOLS = {
        1: [7, 8, 6, 9, 2, 12, 10, 11],   // Phụ 1: Phú, Quy, Nguyện, Minh Đức, An, Tuyết Minh, Như Đức, Hoan (FEAT-352)
        2: [11, 12, 10, 7, 8, 6, 9, 46], // Phụ 2: Hoan, Tuyết Minh, Như Đức, Phú, Quy, Nguyện, Minh Đức (giống Phụ 1 trừ BS An #2), BSNT Minh Khôi (FEAT-410)
        3: [43, 44, 45, 46, 47, 48],      // Phụ 3: 6 BSNT năm 2+ (FEAT-362)
        4: [53, 54, 55, 56]               // Phụ 4: 4 BSNT năm 1 (FEAT-362, tùy chọn)
    };
    var ROBOT_ASSIST_DUAL_2_3_IDS = [46];
    var EXCLUDED_CLINICAL_SCHEDULE_IDS = [50]; // FEAT-362: BS. HV Đặng Cẩm Tú chuyển sang vai trò hỗ trợ

    function isExcludedFromClinicalSchedule(st) {
        if (!st) return false;
        return st.excludeFromSchedule === true || EXCLUDED_CLINICAL_SCHEDULE_IDS.indexOf(Number(st.id)) >= 0;
    }

    var ROBOT_MAX_PER_DAY = 6;
    var ROBOT_STD_WARN_THRESHOLD = 4;
    var FIRST_CASE_MAX_ROBOT = 2;
    var FIRST_CASE_MAX_STD = 1;

    var CLASS_RANK = {
        'PT-ĐB': 0,
        'PT-DB': 0,
        'ĐB': 0,
        'DB': 0,
        'PT-I': 1,
        'I': 1,
        'PT-II': 2,
        'II': 2,
        'PT-III': 3,
        'III': 3
    };

    var DUP_RESOLUTION_META = {
        new_episode_same_patient: {
            label: 'Đợt mổ mới (tái nhập viện / đóng HMNT)',
            reasonChip: 'stoma_closure_reversal',
            note: 'Đợt mổ mới / tái nhập viện cùng bệnh nhân',
            legacyMode: 'staged_procedure'
        },
        same_admission_multistage: {
            label: 'Mổ nhiều thì (cùng đợt)',
            reasonChip: 'planned_two_stage',
            note: 'Phẫu thuật nhiều thì trong cùng đợt nhập viện',
            legacyMode: 'staged_procedure'
        },
        different_patient_same_name: {
            label: 'BN khác trùng tên',
            reasonChip: 'same_name_different_person',
            note: 'Bệnh nhân khác trùng họ tên, năm sinh',
            legacyMode: 'different_patient'
        }
    };

    function normalizeDupResolutionKey(val) {
        var v = String(val || '').trim();
        if (v === 'different_patient') return 'different_patient_same_name';
        if (v === 'staged_procedure' || v === 'new_episode') return 'new_episode_same_patient';
        if (v === 'multistage') return 'same_admission_multistage';
        return DUP_RESOLUTION_META[v] ? v : '';
    }

    function daysBetweenIso(isoA, isoB) {
        var a = String(isoA || '').split('T')[0];
        var b = String(isoB || '').split('T')[0];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
        var pa = a.split('-').map(Number);
        var pb = b.split('-').map(Number);
        var ta = Date.UTC(pa[0], pa[1] - 1, pa[2]);
        var tb = Date.UTC(pb[0], pb[1] - 1, pb[2]);
        return Math.abs(ta - tb) / 86400000;
    }

    var FALLBACK_DIAGNOSIS_TEMPLATES = [
        { id: 'DIAG-01', label: 'Rò hậu môn đơn giản', group: 'hau_mon', keywords: ['ro hau mon', 'ro don gian'], approaches: ['mo'] },
        { id: 'DIAG-02', label: 'Rò hậu môn phức tạp', group: 'hau_mon', keywords: ['ro hau mon', 'ro phuc tap', 'ro xuyen co that'], approaches: ['mo'] },
        { id: 'DIAG-04', label: 'Trĩ nội độ III', group: 'hau_mon', keywords: ['tri', 'tri noi', 'tri do 3', 'tri do iii'], approaches: ['mo'] },
        { id: 'DIAG-07', label: 'Condyloma ống hậu môn', group: 'hau_mon', keywords: ['condyloma', 'sui mao ga'], approaches: ['mo'] },
        { id: 'DIAG-09', label: 'Polyp trực tràng', group: 'hau_mon', keywords: ['polyp truc trang', 'polyp dai trang', 'loan san'], approaches: ['nsth', 'mo', 'robot'] },
        { id: 'DIAG-11', label: 'Ung thư trực tràng giữa', group: 'ung_thu_dtt', keywords: ['k truc trang giua', 'ung thu truc trang giua'], approaches: ['robot', 'noisoi', 'mo'] },
        { id: 'DIAG-13', label: 'Ung thư đại tràng Sigma', group: 'ung_thu_dtt', keywords: ['k dai trang sigma', 'ung thu dai trang sigma', 'sigma'], approaches: ['robot', 'noisoi', 'mo'] },
        { id: 'DIAG-18', label: 'Thoát vị bẹn phải', group: 'thanh_bung', keywords: ['thoat vi ben phai', 'thoat vi ben'], approaches: ['mo', 'noisoi'] }
    ];

    var DIAG_STOP_TOKENS = {
        hau: 1, mon: 1, truc: 1, trang: 1, dai: 1, ong: 1, ben: 1, thanh: 1,
        bung: 1, duong: 1, phai: 1, trai: 1, do: 1, k: 1, u: 1, benh: 1,
        nang: 1, cap: 1, don: 1, gian: 1, phuc: 1, tap: 1, mo: 1, cu: 1,
        hai: 1, loai: 1, va: 1, co: 1, da: 1, sau: 1, truoc: 1, tren: 1,
        duoi: 1, ngoai: 1, trong: 1, giua: 1, thap: 1, cao: 1, nho: 1, lon: 1
    };

    // Compact fallback catalog only used if SurgeryPage._procedureCatalogCache has not loaded yet
    var FALLBACK_CATALOG = {
        procedures: [
            { catalogEntryId: 'ROBOT-H01', dvktCodes: ['03.4157.1208'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori cắt đoạn đại trực tràng' },
            { catalogEntryId: 'ROBOT-H02', dvktCodes: ['03.4157.1208'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori cắt dạ dày' },
            { catalogEntryId: 'ROBOT-H03', dvktCodes: ['03.4157.1208'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori cắt thực quản' },
            { catalogEntryId: 'ROBOT-H04', dvktCodes: ['03.4157.1205'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori cắt gan' },
            { catalogEntryId: 'ROBOT-H05', dvktCodes: ['03.4157.1205'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori cắt nang ống mật chủ' },
            { catalogEntryId: 'ROBOT-H06', dvktCodes: ['03.4157.1205'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori cắt u tụy' },
            { catalogEntryId: 'ROBOT-H07', dvktCodes: ['03.4157.1205'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori u đường mật ngoài gan' },
            { catalogEntryId: 'ROBOT-H08', dvktCodes: ['03.4157.1207'], procedureClass: 'PT-ĐB', approachGroup: 'robot', officialName: 'Phẫu thuật Robot Hinotori điều trị sa sinh dục' }
        ],
        robotClinicalTemplates: [],
        clinicalProcedureTemplates: [],
        clinicalDiagnosisTemplates: [],
        nsthClinicalTemplates: []
    };

    var FALLBACK_METHOD_SUGGESTIONS = [
        { ap: 'mo', diagKw: ['tri'], method: 'Phẫu thuật cắt trĩ bằng Ligasure' },
        { ap: 'mo', diagKw: ['tri'], method: 'Phẫu thuật cắt trĩ bằng dao siêu âm' },
        { ap: 'mo', diagKw: ['tri'], method: 'Tạo hình mô trĩ bằng Laser (LHP)' },
        { ap: 'mo', diagKw: ['tri'], method: 'Phẫu thuật Longo kết hợp khâu treo trĩ' },
        { ap: 'mo', diagKw: ['tri'], method: 'Phẫu thuật cắt trĩ Milligan–Morgan' },
        { ap: 'mo', diagKw: ['tri'], method: 'Phẫu thuật khâu treo triệt mạch trĩ (THD)' },
        { ap: 'mo', diagKw: ['ro', 'ap xe'], method: 'Phẫu thuật thắt đường rò gian cơ thắt (LIFT)' },
        { ap: 'mo', diagKw: ['ro', 'ap xe'], method: 'Phẫu thuật đóng đường rò hậu môn bằng Laser (FiLaC)' },
        { ap: 'mo', diagKw: ['ro', 'ap xe'], method: 'Cắt đường rò phức tạp + chuyển vạt niêm mạc' },
        { ap: 'mo', diagKw: ['ro', 'ap xe'], method: 'Mở ngỏ đường rò hậu môn đơn giản' },
        { ap: 'mo', diagKw: ['thoat vi', 'ben'], method: 'Phục hồi thành bẹn đặt lưới nhân tạo (Lichtenstein)' },
        { ap: 'mo', diagKw: ['thoat vi', 'ben'], method: 'Phục hồi thành bẹn đặt lưới tự dính ProGrip' },
        { ap: 'mo', diagKw: ['hmnt', 'hau mon nhan tao'], method: 'Mổ mở đóng hậu môn nhân tạo kiểu Hartmann' },
        { ap: 'mo', diagKw: ['hoi trang'], method: 'Đóng hồi tràng ra da' },
        { ap: 'noisoi', diagKw: ['sigma', 'dai trang', 'ung thu'], method: 'PTNS cắt đại tràng Sigma nạo vét hạch D3 + nối máy' },
        { ap: 'noisoi', diagKw: ['sigma', 'dai trang', 'tui thua'], method: 'PTNS cắt đại tràng Sigma nối máy EEA' },
        { ap: 'noisoi', diagKw: ['dai trang phai', 'manh trang'], method: 'PTNS cắt đại tràng phải nạo hạch CME' },
        { ap: 'noisoi', diagKw: ['thoat vi', 'ben'], method: 'PTNS điều trị thoát vị bẹn đặt lưới (TAPP)' },
        { ap: 'noisoi', diagKw: ['thoat vi', 'ben'], method: 'PTNS điều trị thoát vị bẹn ngoài phúc mạc (TEP)' },
        { ap: 'noisoi', diagKw: ['ro'], method: 'PTNS điều trị rò hậu môn' },
        { ap: 'robot', diagKw: ['truc trang', 'polyp'], method: 'Phẫu thuật Robot cắt trước thấp (LAR)' },
        { ap: 'robot', diagKw: ['truc trang'], method: 'Phẫu thuật Robot cắt trước thấp + mở hồi tràng ra da' },
        { ap: 'robot', diagKw: ['truc trang'], method: 'Phẫu thuật Robot cắt cụt trực tràng (Miles)' },
        { ap: 'robot', diagKw: ['dai trang', 'sigma'], method: 'Phẫu thuật Robot cắt đại tràng sigma' },
        { ap: 'robot', diagKw: ['dai trang phai', 'manh trang'], method: 'Phẫu thuật Robot cắt đại tràng phải' },
        { ap: 'nsth', diagKw: ['polyp', 'truc trang'], method: 'Cắt polyp trực tràng qua nội soi (EMR)' },
        { ap: 'nsth', diagKw: ['polyp', 'truc trang', 'loan san'], method: 'Cắt tách dưới niêm mạc qua nội soi (ESD)' },
        { ap: 'nsth', diagKw: ['hep', 'mieng noi'], method: 'Nội soi nong miệng nối đại trực tràng' },
        { ap: 'nsth', diagKw: ['chay mau', 'xuat huyet'], method: 'Nội soi can thiệp cầm máu tiêu hoá' }
    ];

    var FALLBACK_DOCTORS = [
        { id: 1, title: 'TS. BSCKII.', name: 'Nguyễn Phú Hữu', role: 'BS Trưởng khoa', col: 'ĐB', colRank: 0, status: 'active' },
        { id: 2, title: 'BSCKII.', name: 'Vũ Khương An', role: 'BS Phó trưởng khoa', col: 'ĐB', colRank: 0, status: 'active' },
        { id: 4, title: 'BSCKII.', name: 'Vũ Ngọc Anh Tuấn', role: 'Bác sĩ chính', col: 'ĐB', colRank: 0, status: 'active' },
        { id: 5, title: 'BSCKII.', name: 'Bùi Hồng Minh Hậu', role: 'Bác sĩ chính', col: 'ĐB', colRank: 0, status: 'active' },
        { id: 6, title: 'BSCKII.', name: 'Võ Chí Nguyện', role: 'Bác sĩ chính', col: 'I', colRank: 1, status: 'active' },
        { id: 7, title: 'ThS. BSCKI.', name: 'Phạm Vĩnh Phú', role: 'Bác sĩ chính', col: 'II', colRank: 2, status: 'active' },
        { id: 8, title: 'ThS. BSCKI.', name: 'Giao Hữu Trường Quy', role: 'Bác sĩ chính', col: 'II', colRank: 2, status: 'active' },
        { id: 9, title: 'ThS. BSCKI.', name: 'Trịnh Hoàng Minh Đức', role: 'Bác sĩ chính', col: 'II', colRank: 2, status: 'active' },
        { id: 10, title: 'BSCKI.', name: 'Trần Như Đức', role: 'Bác sĩ chính', col: 'III', colRank: 3, status: 'active' },
        { id: 11, title: 'BSCKI.', name: 'Lê Văn Hoan', role: 'Bác sĩ chính', col: 'III', colRank: 3, status: 'active' },
        { id: 12, title: 'BSCKI.', name: 'Phạm Thị Tuyết Minh', role: 'Bác sĩ chính', col: 'III', colRank: 3, status: 'active' }
    ];

    var STOP_WORDS = {
        phau: 1, thuat: 1, pt: 1, ptns: 1, va: 1, voi: 1, bang: 1, qua: 1,
        co: 1, khong: 1, tu: 1, cho: 1, cua: 1, cac: 1, mot: 1, nhom: 1,
        phuong: 1, phap: 1, mo: 1, noi: 1, soi: 1, benh: 1, nhan: 1
    };

    var ICON_PATHS = {
        close: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
        star: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
        info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
        robot: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 4v4M9 14h.01M15 14h.01"/></svg>',
        lock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
        clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>'
    };

    // ===== Pure helpers =====
    function esc(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function norm(str) {
        return String(str || '')
            .toLowerCase()
            .replace(/đ/g, 'd')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function upperVi(str) {
        return String(str || '').toLocaleUpperCase('vi-VN');
    }

    function todayIso() {
        var d = new Date();
        var yyyy = d.getFullYear();
        var mm = String(d.getMonth() + 1).padStart(2, '0');
        var dd = String(d.getDate()).padStart(2, '0');
        return yyyy + '-' + mm + '-' + dd;
    }

    function currentYear() {
        return new Date().getFullYear();
    }

    function fmtDateVi(iso) {
        var clean = String(iso || '').split('T')[0];
        var parts = clean.split('-');
        if (parts.length !== 3) return clean;
        return parts[2] + '/' + parts[1] + '/' + parts[0];
    }

    function getWeekDaysForIso(anchorIso) {
        var ref = String(anchorIso || todayIso()).split('T')[0];
        var parts = ref.split('-');
        var dt = (parts.length === 3)
            ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10))
            : new Date();
        if (isNaN(dt.getTime())) dt = new Date();
        var dow = dt.getDay();
        var diffToMon = dow === 0 ? -6 : 1 - dow;
        var mon = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diffToMon);
        var out = [];
        for (var i = 0; i < 7; i++) {
            var d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
            var yyyy = d.getFullYear();
            var mm = String(d.getMonth() + 1).padStart(2, '0');
            var dd = String(d.getDate()).padStart(2, '0');
            out.push({
                iso: yyyy + '-' + mm + '-' + dd,
                label: DAY_LABELS[i],
                short: dd + '/' + mm,
                priorityDocId: PRIORITY_DOC_BY_WEEK_IDX[i]
            });
        }
        return out;
    }

    function tokenize(normStr) {
        if (!normStr) return [];
        var all = normStr.split(/[^a-z0-9]+/).filter(Boolean);
        var content = all.filter(function (t) { return t.length >= 2 && !STOP_WORDS[t]; });
        return content.length ? content : all;
    }

    function isMalignantContext(methodText, diagText) {
        var combined = norm(String(methodText || '') + ' ' + String(diagText || ''));
        if (!combined) return false;
        return /(?:^|\s)(k|ung thu|carcinoma|ca|nao hach|nao vet hach|hach d2|hach d3|cme|tme)(?=\s|$)/.test(combined);
    }

    function formatStaffName(st) {
        if (!st) return '';
        if (st.fullName) return String(st.fullName).trim();
        var title = String(st.title || '').trim();
        var name = String(st.name || '').trim();
        if (title && name && name.indexOf(title) !== 0) {
            return (title + ' ' + name).trim();
        }
        return name || title;
    }

    function shortStaffName(st) {
        if (!st) return '';
        return String(st.name || st.short || formatStaffName(st)).trim();
    }

    function normalizeColCode(raw) {
        var up = String(raw || '').trim().toUpperCase();
        if (!up) return '';
        if (up === 'DB' || up === 'ĐB' || up === 'PT-DB' || up === 'PT-ĐB') return 'ĐB';
        if (up === 'PT-I') return 'I';
        if (up === 'PT-II') return 'II';
        if (up === 'PT-III') return 'III';
        return up;
    }

    function colRankOf(raw) {
        var up = String(raw || '').trim().toUpperCase();
        if (Object.prototype.hasOwnProperty.call(CLASS_RANK, up)) return CLASS_RANK[up];
        return null;
    }

    function isDoctorRole(st) {
        if (!st) return false;
        var role = norm(st.role || '');
        var title = norm(st.title || '');
        if (role.indexOf('dieu duong') >= 0 || role.indexOf('ho ly') >= 0 || role.indexOf('thu ky') >= 0) {
            return false;
        }
        return (
            role.indexOf('bac si') >= 0 ||
            role.indexOf('truong khoa') >= 0 ||
            role.indexOf('pho truong khoa') >= 0 ||
            role.indexOf('bs ') >= 0 ||
            title.indexOf('bs') >= 0
        );
    }

    function isTraineeDoctor(st) {
        if (!st) return false;
        var role = norm(st.role || '');
        var title = norm(st.title || '');
        var name = norm(st.name || '');
        return (
            role.indexOf('hoc vien') >= 0 ||
            role.indexOf('bsnt') >= 0 ||
            role.indexOf('noi tru') >= 0 ||
            title.indexOf('bsnt') >= 0 ||
            title.indexOf('hoc vien') >= 0 ||
            name.indexOf('bsnt') >= 0
        );
    }

    function isStaffActive(st) {
        if (!st) return false;
        if (st.active === false) return false;
        if (st.status && String(st.status).toLowerCase() !== 'active') return false;
        return true;
    }

    function makeIdempotencyKey() {
        if (global.crypto && typeof global.crypto.randomUUID === 'function') {
            return 'surg_' + global.crypto.randomUUID();
        }
        return 'surg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
    }

    function blankState(defaultDate) {
        return {
            mode: 'new', // 'new' | 'edit'
            editingId: null,
            editingRecord: null,
            step: 1,
            patientName: '',
            birthYear: '',
            gender: '',
            surgeryType: 'chuongtrinh',
            approach: '',
            wardRoom: '',
            admissionSource: 'tai_khoa',
            admittingDoc: '',
            phone: '',
            date: defaultDate || todayIso(),
            isFirstCase: false,
            isAfter16h: false,
            robotCaseSlot: '',
            diagnosis: '',
            diagExpanded: false,
            method: '',
            dvktId: '',
            dvktCode: '',
            dvktOfficialName: '',
            dvktClass: '',
            dvktSearch: '',
            outsideCatalog: false,
            outsideReason: '',
            duration: '',
            mainSurgeonId: null,
            docTab: 'khoa',
            mainSearch: '',
            assist1: null,
            assist2: null,
            assist3: null,
            assist4: null,
            a1Tab: 'khoa',
            a1Search: '',
            notes: '',
            dupOverrideMode: '', // '' | 'different_patient' | 'staged_procedure'
            dupMatchedIds: [],
            legacyRobotSystem: '', // Preserved read-only only if editing a historical Da Vinci case
            saving: false
        };
    }

    var UnifiedSurgeryForm = {
        state: blankState(),
        _opts: {},
        _overlayEl: null,
        _triggerEl: null,
        _vvHandler: null,
        _keyHandler: null,
        _toastTimer: null,
        _catalogLoading: false,

        // Exposed config (can be overridden by integration layer before opening)
        ROBOT_CERTIFIED_MAIN_IDS: ROBOT_CERTIFIED_MAIN_IDS.slice(),
        ROBOT_EXPANSION_MAIN_IDS: ROBOT_EXPANSION_MAIN_IDS.slice(),
        ROBOT_ASSIST_SLOT_POOLS: {
            1: ROBOT_ASSIST_SLOT_POOLS[1].slice(),
            2: ROBOT_ASSIST_SLOT_POOLS[2].slice(),
            3: ROBOT_ASSIST_SLOT_POOLS[3].slice(),
            4: ROBOT_ASSIST_SLOT_POOLS[4].slice()
        },
        ROBOT_ASSIST_DUAL_2_3_IDS: ROBOT_ASSIST_DUAL_2_3_IDS.slice(),

        // ===== External Data Adapters (read-only hooks into existing PTDTT modules) =====
        _getCatalog: function () {
            if (_SurgeryPage() && _SurgeryPage()._procedureCatalogCache && Array.isArray(_SurgeryPage()._procedureCatalogCache.procedures)) {
                return _SurgeryPage()._procedureCatalogCache;
            }
            if (this._opts.catalog && Array.isArray(this._opts.catalog.procedures)) {
                return this._opts.catalog;
            }
            return FALLBACK_CATALOG;
        },

        _ensureCatalogLoaded: function () {
            var self = this;
            if (this._catalogLoading) return;
            if (_SurgeryPage() && _SurgeryPage()._procedureCatalogCache && Array.isArray(_SurgeryPage()._procedureCatalogCache.procedures)) {
                return;
            }
            var loader = null;
            if (_SurgeryPage() && typeof _SurgeryPage()._ensureProcedureCatalog === 'function') {
                loader = function () { return _SurgeryPage()._ensureProcedureCatalog(); };
            } else if (_SurgeryPage() && typeof _SurgeryPage().loadProcedureCatalog === 'function') {
                loader = function () { return _SurgeryPage().loadProcedureCatalog(); };
            } else if (_SurgeryPage() && typeof _SurgeryPage().ensureProcedureCatalogLoaded === 'function') {
                loader = function () { return _SurgeryPage().ensureProcedureCatalogLoaded(); };
            }
            if (!loader) return;
            this._catalogLoading = true;
            Promise.resolve(loader()).then(function () {
                self._catalogLoading = false;
                if (self._isOpen() && self.state.step === 2) {
                    self._renderStep2();
                    self._renderColumnCheck();
                }
            }).catch(function () {
                self._catalogLoading = false;
            });
        },

        _getAllRealSurgeries: function () {
            var raw = [];
            if (Array.isArray(this._opts.surgeries)) {
                raw = this._opts.surgeries;
            } else if (_SurgeryPage() && typeof _SurgeryPage().getAllSurgeries === 'function') {
                raw = _SurgeryPage().getAllSurgeries() || [];
            } else if (_Store() && typeof _Store().getAll === 'function') {
                raw = _Store().getAll('surgeries') || [];
            }
            // Silently exclude [TEST] sandbox records from all real-schedule checks
            return raw.filter(function (s) {
                return s && s.isTestSandboxCase !== true;
            });
        },

        _getInternalDoctors: function () {
            var raw = null;
            if (Array.isArray(this._opts.staff)) {
                raw = this._opts.staff;
            } else if (_Store() && typeof _Store().getAll === 'function') {
                raw = _Store().getAll('staff');
            }
            if (!Array.isArray(raw) || !raw.length) {
                return FALLBACK_DOCTORS.map(function (d) {
                    return {
                        id: d.id,
                        name: formatStaffName(d),
                        short: d.name,
                        role: d.role,
                        scope: 'khoa',
                        isTrainee: false
                    };
                });
            }
            return raw.filter(function (st) {
                return isStaffActive(st) && isDoctorRole(st) && !isExcludedFromClinicalSchedule(st);
            }).map(function (st) {
                return {
                    id: Number(st.id),
                    name: formatStaffName(st),
                    short: shortStaffName(st),
                    role: st.role || 'Bác sĩ',
                    scope: 'khoa',
                    isTrainee: isTraineeDoctor(st)
                };
            });
        },

        _getExternalDoctors: function () {
            var raw = null;
            if (Array.isArray(this._opts.externalDoctors)) {
                raw = this._opts.externalDoctors;
            } else if (_Store() && typeof _Store().getAll === 'function') {
                raw = _Store().getAll('externalDoctors');
            }
            if (!Array.isArray(raw)) return [];
            return raw.filter(function (d) {
                return d && d.active !== false;
            }).map(function (d) {
                return {
                    id: Number(d.id),
                    name: formatStaffName(d) + (d.department || d.specialty ? ' (' + (d.department || d.specialty) + ')' : ''),
                    short: shortStaffName(d),
                    role: d.specialty || d.department || 'Ngoài khoa',
                    scope: 'ext',
                    isTrainee: false
                };
            });
        },

        _getAllDoctorsMap: function () {
            var map = {};
            this._getInternalDoctors().forEach(function (d) { map[d.id] = d; });
            this._getExternalDoctors().forEach(function (d) { map[d.id] = d; });
            return map;
        },

        _getDoctorById: function (id) {
            if (id == null || id === '') return null;
            var nid = Number(id);
            var map = this._getAllDoctorsMap();
            if (map[nid]) return map[nid];
            // Fallback for historical/support staff records excluded from active pickers
            var raw = Array.isArray(this._opts.staff)
                ? this._opts.staff
                : (_Store() && typeof _Store().getAll === 'function' ? _Store().getAll('staff') : []);
            if (Array.isArray(raw)) {
                var hit = raw.find(function (st) { return Number(st.id) === nid; });
                if (hit) {
                    return {
                        id: nid,
                        name: formatStaffName(hit),
                        short: shortStaffName(hit),
                        role: hit.role || 'Bác sĩ',
                        scope: 'khoa',
                        isTrainee: isTraineeDoctor(hit)
                    };
                }
            }
            return null;
        },

        _getAllowedRobotMainIds: function () {
            if (Array.isArray(this._opts.robotCertifiedMainIds) && this._opts.robotCertifiedMainIds.length) {
                return this._opts.robotCertifiedMainIds.map(Number);
            }
            // Feature flag for pre-configured expansion ([1, 2, 5]) — current default is [1]
            if (this._opts.enableRobotSurgeonExpansion === true) {
                return this.ROBOT_EXPANSION_MAIN_IDS.slice();
            }
            return this.ROBOT_CERTIFIED_MAIN_IDS.slice();
        },

        _canEditRobotAssistants: function () {
            if (typeof this._opts.canEditRobotAssistants === 'boolean') {
                return this._opts.canEditRobotAssistants;
            }
            if (_Auth() && typeof _Auth().canEditRobotAssistants === 'function') {
                return Boolean(_Auth().canEditRobotAssistants());
            }
            return false;
        },

        _canEditRobotSchedule: function () {
            if (typeof this._opts.canEditRobotSchedule === 'boolean') {
                return this._opts.canEditRobotSchedule;
            }
            if (_Auth() && typeof _Auth().canEditRobotSchedule === 'function') {
                return Boolean(_Auth().canEditRobotSchedule());
            }
            return Boolean(
                _RobotSchedulePage() &&
                _RobotSchedulePage()._bootstrap &&
                _RobotSchedulePage()._bootstrap.permissions &&
                _RobotSchedulePage()._bootstrap.permissions.canEditSchedule
            );
        },

        _robotSlotMaxForSystem: function (sys) {
            return String(sys || 'H').toUpperCase() === 'D' ? 1 : 2;
        },

        _robotSlotCountsForDate: function (iso, sys) {
            var counts = { 'Ca 1': 0, 'Ca 2': 0, 'Ca 3': 0 };
            var targetSys = String(sys || 'H').toUpperCase() === 'D' ? 'D' : 'H';
            var editingId = this.state.editingId;
            var editingCode = (this.state.editingRecord && this.state.editingRecord.robotCaseId)
                ? String(this.state.editingRecord.robotCaseId).trim()
                : '';
            var seenCodes = {};

            this._getAllRealSurgeries().forEach(function (s) {
                if (editingId != null && String(s.id) === String(editingId)) return;
                if (s.date !== iso) return;
                if (s.approachType !== 'robot' && s.surgeryType !== 'robot') return;
                var code = s.robotCaseId ? String(s.robotCaseId).trim() : '';
                if (code) seenCodes[code] = true;
                var meta = (s.robotSyncMeta && typeof s.robotSyncMeta === 'object') ? s.robotSyncMeta : {};
                var recSys = String(s.robotSystem || meta.robotSystem || 'H').toUpperCase() === 'D' ? 'D' : 'H';
                if (recSys !== targetSys) return;
                var rawSlot = String(s.robotCaseSlot || meta.caseSlot || '').trim();
                var slot = ROBOT_SLOTS.indexOf(rawSlot) >= 0 ? rawSlot : (s.isFirstCase ? 'Ca 1' : 'Ca 2');
                counts[slot] = (counts[slot] || 0) + 1;
            });

            var rCases = (_RobotSchedulePage() && _RobotSchedulePage()._bootstrap && Array.isArray(_RobotSchedulePage()._bootstrap.cases))
                ? _RobotSchedulePage()._bootstrap.cases
                : [];
            rCases.forEach(function (c) {
                if (!c || c.isTestSandboxCase) return;
                if (c.status !== 'da_xep_robot' && c.status !== 'da_mo') return;
                if (String(c.surgeryDate || '').trim() !== iso) return;
                var code = String(c.robotCaseCode || c.soNV || '').trim();
                if (code && (code === editingCode || seenCodes[code])) return;
                var recSys = String(c.robotSystem || 'H').toUpperCase() === 'D' ? 'D' : 'H';
                if (recSys !== targetSys) return;
                var rawSlot = String(c.caseSlot || '').trim();
                var slot = ROBOT_SLOTS.indexOf(rawSlot) >= 0 ? rawSlot : 'Ca 1';
                counts[slot] = (counts[slot] || 0) + 1;
            });

            return counts;
        },

        _pickDefaultRobotSlot: function (iso, sys) {
            var max = this._robotSlotMaxForSystem(sys);
            var counts = this._robotSlotCountsForDate(iso, sys);
            for (var i = 0; i < ROBOT_SLOTS.length; i++) {
                var sl = ROBOT_SLOTS[i];
                if ((counts[sl] || 0) < max) return sl;
            }
            return 'Ca 1';
        },

        _syncRobotSlotForDate: function () {
            if (this.state.surgeryType !== 'robot') return;
            var sys = (this.state.legacyRobotSystem === 'D' && this.state.editingId) ? 'D' : 'H';
            var max = this._robotSlotMaxForSystem(sys);
            var counts = this._robotSlotCountsForDate(this.state.date, sys);
            var cur = String(this.state.robotCaseSlot || '').trim();
            if (ROBOT_SLOTS.indexOf(cur) < 0 || (counts[cur] || 0) >= max) {
                cur = this._pickDefaultRobotSlot(this.state.date, sys);
            }
            this.state.robotCaseSlot = cur;
            this.state.isFirstCase = (cur === 'Ca 1');
        },

        _getDutyConflicts: function (dateIso) {
            if (typeof this._opts.getDutyConflicts === 'function') {
                return this._opts.getDutyConflicts(dateIso) || { trucKhoa: new Set(), trucBV: new Set() };
            }
            if (_SchedulePage() && typeof _SchedulePage()._getDutyConflictsForDate === 'function') {
                var c = _SchedulePage()._getDutyConflictsForDate(dateIso);
                return {
                    trucKhoa: c && c.trucKhoa ? c.trucKhoa : new Set(),
                    trucBV: c && c.trucBV ? c.trucBV : new Set()
                };
            }
            return { trucKhoa: new Set(), trucBV: new Set() };
        },

        _resolveAttendingColumn: function (staffId, dateIso) {
            if (!staffId) return null;
            if (_SurgeryPage() && typeof _SurgeryPage().resolveAttendingColumnForDate === 'function') {
                var res = _SurgeryPage().resolveAttendingColumnForDate(staffId, dateIso);
                if (res && res.exemptPreBaseline) return null;
                if (res && res.col) {
                    var ap = this.state.surgeryType === 'robot' ? 'robot' : (this.state.approach || 'mo');
                    var rawCol = ap === 'noisoi' ? (res.col.lap || res.col.open) : (res.col.open || res.col.lap);
                    if (ap === 'robot') rawCol = res.col.robot ? 'ĐB' : (res.col.open || res.col.lap);
                    var label = normalizeColCode(rawCol);
                    return { code: label, rank: colRankOf(label), noticeRef: res.noticeRef || '' };
                }
            }
            // Fallback lookup
            for (var i = 0; i < FALLBACK_DOCTORS.length; i++) {
                if (FALLBACK_DOCTORS[i].id === Number(staffId)) {
                    return { code: FALLBACK_DOCTORS[i].col, rank: FALLBACK_DOCTORS[i].colRank, noticeRef: '' };
                }
            }
            return null;
        },

        _getWardRooms: function () {
            if (_RobotSchedulePage() && _RobotSchedulePage()._bootstrap && Array.isArray(_RobotSchedulePage()._bootstrap.wardRooms) && _RobotSchedulePage()._bootstrap.wardRooms.length) {
                return _RobotSchedulePage()._bootstrap.wardRooms.map(function (r) {
                    return r === 'ngoai_tru' ? 'Ngoại trú' : r;
                });
            }
            return WARD_ROOMS.slice();
        },

        // ===== Business Rule Helpers =====
        _robotCountForDate: function (iso) {
            var editingId = this.state.editingId;
            return this._getAllRealSurgeries().filter(function (s) {
                if (editingId != null && String(s.id) === String(editingId)) return false;
                return s.date === iso && (s.approachType === 'robot' || s.surgeryType === 'robot');
            }).length;
        },

        _firstCaseUsed: function (iso, isRobot) {
            var editingId = this.state.editingId;
            return this._getAllRealSurgeries().filter(function (s) {
                if (editingId != null && String(s.id) === String(editingId)) return false;
                if (s.date !== iso || !s.isFirstCase) return false;
                var recIsRobot = (s.approachType === 'robot' || s.surgeryType === 'robot');
                return isRobot ? recIsRobot : !recIsRobot;
            });
        },

        _isOverColumn: function () {
            if (!this.state.mainSurgeonId) return false;
            if (this.state.approach === 'nsth' || this.state.outsideCatalog || !this.state.dvktClass) return false;
            var dvktRank = colRankOf(this.state.dvktClass);
            if (dvktRank == null) return false;
            var colInfo = this._resolveAttendingColumn(this.state.mainSurgeonId, this.state.date);
            if (!colInfo || colInfo.rank == null) return false;
            return colInfo.rank > dvktRank;
        },

        _findDuplicates: function () {
            var nameKey = norm(this.state.patientName);
            var year = String(this.state.birthYear || '').trim();
            if (!nameKey || year.length !== 4) return [];
            var editingId = this.state.editingId;
            var curDate = String(this.state.date || '').split('T')[0];
            return this._getAllRealSurgeries().filter(function (s) {
                if (editingId != null && String(s.id) === String(editingId)) return false;
                var sName = norm(s.patientName);
                var sYear = String(s.birthYear || '').trim();
                if (sName !== nameKey || sYear !== year) return false;
                // Align strictly with backend Tier 2: Name + BirthYear within 365 days (gender-agnostic)
                var gap = daysBetweenIso(curDate, s.date);
                return gap == null || gap <= 365;
            });
        },

        _getDiagnosisSuggestions: function () {
            var cat = this._getCatalog();
            var pool = (Array.isArray(cat.clinicalDiagnosisTemplates) && cat.clinicalDiagnosisTemplates.length)
                ? cat.clinicalDiagnosisTemplates
                : FALLBACK_DIAGNOSIS_TEMPLATES;
            var ap = this.state.surgeryType === 'robot' ? 'robot' : (this.state.approach || '');
            var dq = norm(this.state.diagnosis);
            var dTokens = tokenize(dq);

            if (!dq) {
                var ordered = pool.slice();
                if (ap) {
                    ordered.sort(function (a, b) {
                        var aHit = Array.isArray(a.approaches) && a.approaches.indexOf(ap) >= 0 ? 0 : 1;
                        var bHit = Array.isArray(b.approaches) && b.approaches.indexOf(ap) >= 0 ? 0 : 1;
                        if (aHit !== bHit) return aHit - bHit;
                        if (ap === 'robot') {
                            var aOnc = a.group === 'ung_thu_dtt' || a.id === 'DIAG-25' ? 0 : 1;
                            var bOnc = b.group === 'ung_thu_dtt' || b.id === 'DIAG-25' ? 0 : 1;
                            return aOnc - bOnc;
                        }
                        return 0;
                    });
                }
                return {
                    items: this.state.diagExpanded ? ordered : ordered.slice(0, 8),
                    total: pool.length,
                    filtered: false
                };
            }

            var matched = pool.filter(function (d) {
                if (!d || !d.label) return false;
                var kws = Array.isArray(d.keywords) ? d.keywords : [];
                var hay = norm(d.label + ' ' + kws.join(' '));
                if (hay.indexOf(dq) >= 0) return true;
                return dTokens.length > 0 && dTokens.every(function (tk) { return hay.indexOf(tk) >= 0; });
            });
            return {
                items: matched.slice(0, 10),
                total: pool.length,
                filtered: true
            };
        },

        _getMethodSuggestions: function () {
            var ap = this.state.surgeryType === 'robot' ? 'robot' : (this.state.approach || 'mo');
            var dq = norm(this.state.diagnosis);
            if (!dq) return [];
            var dTokens = tokenize(dq);
            var cat = this._getCatalog();
            var results = [];
            var seen = {};

            function pushUnique(text, dvktEntryId) {
                var clean = String(text || '').trim();
                var key = norm(clean);
                if (!clean || seen[key]) return;
                seen[key] = true;
                results.push({ method: clean, dvktEntryId: dvktEntryId || '' });
            }

            function scoreByDiagKeywords(diagKws) {
                var kws = Array.isArray(diagKws) ? diagKws : [];
                if (!kws.length) return 0;
                var phraseScore = 0;
                kws.forEach(function (k) {
                    var nk = norm(k);
                    if (!nk) return;
                    if (dq === nk) {
                        phraseScore = Math.max(phraseScore, 100 + nk.length);
                    } else if (dq.indexOf(nk) >= 0) {
                        phraseScore += 30 + nk.length * 2;
                    } else if (dq.length >= 4 && nk.indexOf(dq) >= 0) {
                        phraseScore += 20 + dq.length;
                    }
                });
                if (phraseScore > 0) return phraseScore;

                var tokenScore = 0;
                var kwHay = kws.map(norm).join(' ');
                dTokens.forEach(function (tk) {
                    if (tk.length < 3 || DIAG_STOP_TOKENS[tk]) return;
                    var re = new RegExp('(?:^|\\s)' + tk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:$|\\s)');
                    if (re.test(kwHay)) tokenScore += 8;
                });
                return tokenScore;
            }

            if (ap === 'robot' && Array.isArray(cat.robotClinicalTemplates) && cat.robotClinicalTemplates.length) {
                var rScored = cat.robotClinicalTemplates.map(function (t) {
                    return { t: t, score: scoreByDiagKeywords(t && t.diagKeywords) };
                }).filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score; });
                rScored.forEach(function (x) {
                    var t = x.t;
                    if (Array.isArray(t.variants) && t.variants.length) {
                        t.variants.forEach(function (v) { pushUnique(v, t.dvktEntryId); });
                    } else {
                        pushUnique(t.clinicalName || t.shortLabel, t.dvktEntryId);
                    }
                });
            } else if ((ap === 'mo' || ap === 'noisoi') && Array.isArray(cat.clinicalProcedureTemplates) && cat.clinicalProcedureTemplates.length) {
                var sPool = cat.clinicalProcedureTemplates.filter(function (t) { return t && t.approachGroup === ap; });
                var sScored = sPool.map(function (t) {
                    return { t: t, score: scoreByDiagKeywords(t.diagKeywords) };
                }).filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score; });
                sScored.forEach(function (x) {
                    pushUnique(x.t.label, x.t.dvktEntryId);
                });
            } else if (ap === 'nsth' && Array.isArray(cat.nsthClinicalTemplates) && cat.nsthClinicalTemplates.length) {
                var nScored = cat.nsthClinicalTemplates.map(function (t) {
                    return { t: t, score: scoreByDiagKeywords(t && t.diagKeywords) };
                }).filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score; });
                nScored.forEach(function (x) {
                    pushUnique(x.t.label, '');
                });
            } else {
                // Pre-load fallback only when catalog template arrays are empty
                var fPool = FALLBACK_METHOD_SUGGESTIONS.filter(function (s) { return s.ap === ap; });
                var fScored = fPool.map(function (s) {
                    return { s: s, score: scoreByDiagKeywords(s.diagKw) };
                }).filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score; });
                fScored.forEach(function (x) {
                    pushUnique(x.s.method, '');
                });
            }

            return results.slice(0, 8);
        },

        _getDvktSuggestions: function () {
            var self = this;
            var ap = this.state.surgeryType === 'robot' ? 'robot' : (this.state.approach || 'mo');
            var cat = this._getCatalog();
            var procs = Array.isArray(cat.procedures) ? cat.procedures : [];
            var pool = procs.filter(function (p) {
                if (!p) return false;
                if (ap === 'robot') return p.approachGroup === 'robot';
                return p.approachGroup === ap;
            });

            var mq = norm(this.state.method);
            var dq = norm(this.state.diagnosis);
            var sq = norm(this.state.dvktSearch);
            var mTokens = tokenize(mq);
            var dTokens = tokenize(dq);
            var isMal = isMalignantContext(this.state.method, this.state.diagnosis);

            // Bonus from real catalog templates
            var templateBonus = {};
            var tpls = ap === 'robot'
                ? (cat.robotClinicalTemplates || [])
                : (cat.clinicalProcedureTemplates || []).filter(function (t) { return t && t.approachGroup === ap; });
            var qCheck = mq || dq;
            if (qCheck) {
                tpls.forEach(function (tpl) {
                    var best = 0;
                    var mKws = Array.isArray(tpl.methodKeywords) ? tpl.methodKeywords : [];
                    mKws.forEach(function (kw) {
                        var nk = norm(kw);
                        if (nk && qCheck.indexOf(nk) >= 0 && nk.length > best) best = nk.length;
                    });
                    if (ap === 'robot' && tpl.clinicalName && qCheck.indexOf(norm(tpl.clinicalName)) >= 0) {
                        best = Math.max(best, norm(tpl.clinicalName).length);
                    }
                    if (best > 0 && tpl.dvktEntryId) {
                        var bonus = 25 + best;
                        if (!templateBonus[tpl.dvktEntryId] || bonus > templateBonus[tpl.dvktEntryId]) {
                            templateBonus[tpl.dvktEntryId] = bonus;
                        }
                    }
                });
            }

            if (sq) {
                pool = pool.filter(function (p) {
                    var codeStr = Array.isArray(p.dvktCodes) ? p.dvktCodes.join(' ') : '';
                    var hay = norm(String(p.catalogEntryId || '') + ' ' + String(p.officialName || '') + ' ' + codeStr);
                    return hay.indexOf(sq) >= 0;
                });
            }

            var scored = pool.map(function (p) {
                var id = String(p.catalogEntryId || '');
                var nameNorm = norm(p.officialName || p.normalizedName || '');
                var codeStr = Array.isArray(p.dvktCodes) && p.dvktCodes.length ? String(p.dvktCodes[0]) : id;
                var cls = (p.procedureClass && p.procedureClass !== 'unclassified') ? p.procedureClass : '';
                var score = templateBonus[id] || 0;

                if (self.state.dvktId && self.state.dvktId === id) score += 1000;
                mTokens.forEach(function (tk) {
                    if (nameNorm.indexOf(tk) >= 0) score += 6;
                });
                dTokens.forEach(function (tk) {
                    if (nameNorm.indexOf(tk) >= 0) score += 2;
                });
                if (isMal && (nameNorm.indexOf('nao vet hach') >= 0 || nameNorm.indexOf('nao hach') >= 0 || cls === 'PT-ĐB')) {
                    score += 8;
                }
                if (mq && nameNorm === mq) score += 80;

                return {
                    id: id,
                    code: codeStr,
                    name: String(p.officialName || id),
                    cls: cls || 'Chưa phân hạng',
                    rawCls: cls,
                    score: score
                };
            });

            scored.sort(function (a, b) { return b.score - a.score; });
            var limit = ap === 'robot' ? 8 : (sq ? 12 : 5);
            return scored.slice(0, limit);
        },

        _getRobotAssistPool: function (slotNum) {
            var self = this;
            var docs = this._getInternalDoctors();
            var poolIds1 = this.ROBOT_ASSIST_SLOT_POOLS[1] || [];
            var poolIds2 = this.ROBOT_ASSIST_SLOT_POOLS[2] || [];
            var poolIds3 = this.ROBOT_ASSIST_SLOT_POOLS[3] || ROBOT_ASSIST_SLOT_POOLS[3];
            var poolIds4 = this.ROBOT_ASSIST_SLOT_POOLS[4] || ROBOT_ASSIST_SLOT_POOLS[4];
            var list = [];

            if (slotNum === 1 || slotNum === 2) {
                var targetIds = slotNum === 1 ? poolIds1 : poolIds2;
                targetIds.forEach(function (tid) {
                    var hit = docs.find(function (d) { return d.id === Number(tid); });
                    if (hit) list.push(hit);
                });
            } else if (slotNum === 3) {
                // Slot 3: đúng 6 BSNT năm 2+ (Phú, Kiệt, Luân, Khôi, Sang, Thành) — giữ #46 dual 2/3, loại #50 và 4 BSNT năm 1
                poolIds3.forEach(function (tid) {
                    var hit = docs.find(function (d) { return d.id === Number(tid); });
                    if (hit) list.push(hit);
                });
            } else {
                // Slot 4: 4 BSNT năm 1 (Hiếu, Khánh Duy, Tình, Anh Phương) + BSNT/HV mới từ 21/12/2026
                poolIds4.forEach(function (tid) {
                    var hit = docs.find(function (d) { return d.id === Number(tid); });
                    if (hit) list.push(hit);
                });
                var rawStaff = Array.isArray(this._opts.staff)
                    ? this._opts.staff
                    : (_Store() && typeof _Store().getAll === 'function' ? _Store().getAll('staff') : []);
                if (Array.isArray(rawStaff)) {
                    rawStaff.forEach(function (st) {
                        var sid = Number(st.id);
                        if (isStaffActive(st) && !isExcludedFromClinicalSchedule(st) && isTraineeDoctor(st) &&
                            poolIds1.indexOf(sid) < 0 && poolIds2.indexOf(sid) < 0 && poolIds3.indexOf(sid) < 0 &&
                            String(st.startDate || '') >= '2026-12-21' &&
                            !list.some(function (x) { return x.id === sid; })) {
                            var docObj = docs.find(function (d) { return d.id === sid; });
                            if (docObj) list.push(docObj);
                        }
                    });
                }
            }

            return list.filter(function (d) {
                if (d.id === Number(self.state.mainSurgeonId)) return false;
                for (var s = 1; s <= 4; s++) {
                    if (s !== slotNum && Number(self.state['assist' + s]) === d.id) return false;
                }
                return true;
            });
        },

        // ===== Public Lifecycle API =====
        openNew: function (opts) {
            opts = opts || {};
            this._opts = opts;
            this._triggerEl = document.activeElement || null;
            this.state = blankState(opts.defaultDate || opts.date || todayIso());
            this.state.mode = 'new';
            if (opts.surgeryType) {
                this.state.surgeryType = opts.surgeryType;
                if (opts.surgeryType === 'robot') {
                    this.state.approach = 'robot';
                    this.state.duration = 180;
                    this.state.robotCaseSlot = this._pickDefaultRobotSlot(this.state.date, 'H');
                    this.state.isFirstCase = (this.state.robotCaseSlot === 'Ca 1');
                    var allowed = this._getAllowedRobotMainIds();
                    if (allowed.length === 1) this.state.mainSurgeonId = allowed[0];
                }
            }
            this.state.step = opts.startStep || 1;
            this._mount();
            this._ensureCatalogLoaded();
            this._renderAll();
        },

        openEdit: function (caseOrId, focusStep, opts) {
            opts = opts || {};
            this._opts = opts;
            this._triggerEl = document.activeElement || null;
            var rec = (caseOrId && typeof caseOrId === 'object')
                ? caseOrId
                : this._getAllRealSurgeries().find(function (s) { return String(s.id) === String(caseOrId); });
            if (!rec) {
                this._toast('Không tìm thấy thông tin ca mổ để chỉnh sửa.');
                return;
            }
            var isRobot = (rec.surgeryType === 'robot' || rec.approachType === 'robot');
            var st = blankState(rec.date || todayIso());
            st.mode = 'edit';
            st.editingId = rec.id;
            st.editingRecord = rec;
            st.step = (focusStep === 1 || focusStep === 2 || focusStep === 3) ? focusStep : 1;
            st.patientName = upperVi(rec.patientName || '');
            st.birthYear = rec.birthYear != null ? String(rec.birthYear) : '';
            st.gender = rec.gender || '';
            st.surgeryType = isRobot ? 'robot' : (rec.surgeryType || 'chuongtrinh');
            st.approach = isRobot ? 'robot' : (rec.approachType || rec.approach || '');
            st.wardRoom = rec.wardRoom === 'ngoai_tru' ? 'Ngoại trú' : (rec.wardRoom || '');
            st.admissionSource = rec.admissionSource || 'tai_khoa';
            st.admittingDoc = rec.admittingDoc || rec.admittingDoctorName || '';
            st.phone = rec.phone || '';
            st.date = String(rec.date || todayIso()).split('T')[0];
            if (isRobot) {
                var rawRecSlot = String(rec.robotCaseSlot || (rec.robotSyncMeta && rec.robotSyncMeta.caseSlot) || '').trim();
                st.robotCaseSlot = ROBOT_SLOTS.indexOf(rawRecSlot) >= 0 ? rawRecSlot : (rec.isFirstCase ? 'Ca 1' : 'Ca 2');
                st.isFirstCase = (st.robotCaseSlot === 'Ca 1');
            } else {
                st.robotCaseSlot = '';
                st.isAfter16h = (st.surgeryType === 'yeucau') && Boolean(rec.isAfter16h);
                st.isFirstCase = (st.surgeryType === 'yeucau' || st.isAfter16h) ? false : Boolean(rec.isFirstCase);
            }
            st.diagnosis = rec.diagnosis || '';
            st.method = rec.method || '';
            st.dvktId = rec.dvktEntryId || rec.dvktId || '';
            st.dvktCode = rec.dvktCode || '';
            st.dvktOfficialName = rec.dvktOfficialName || '';
            st.dvktClass = rec.procedureClass || rec.dvktClass || '';
            st.outsideCatalog = (st.dvktId === 'OUTSIDE_CATALOG');
            st.outsideReason = rec.dvktOutsideReason || rec.outsideReason || '';
            st.duration = rec.duration != null ? Number(rec.duration) : '';
            st.mainSurgeonId = rec.mainSurgeon != null ? Number(rec.mainSurgeon) : (rec.mainSurgeonId != null ? Number(rec.mainSurgeonId) : null);
            st.assist1 = rec.assistSurgeon1 != null ? Number(rec.assistSurgeon1) : (rec.assist1 != null ? Number(rec.assist1) : null);
            st.assist2 = rec.assistSurgeon2 != null ? Number(rec.assistSurgeon2) : (rec.assist2 != null ? Number(rec.assist2) : null);
            st.assist3 = rec.assistSurgeon3 != null ? Number(rec.assistSurgeon3) : (rec.assist3 != null ? Number(rec.assist3) : null);
            st.assist4 = rec.assistSurgeon4 != null ? Number(rec.assistSurgeon4) : (rec.assist4 != null ? Number(rec.assist4) : null);
            st.a1Search = '';
            st.notes = rec.notes || '';
            st.legacyRobotSystem = (isRobot && rec.robotSystem === 'D') ? 'D' : '';

            // Auto-switch doctor tab if editing external surgeon
            if (st.mainSurgeonId && !isRobot) {
                var doc = this._getDoctorById(st.mainSurgeonId);
                if (doc && doc.scope === 'ext') st.docTab = 'ext';
            }
            if (st.assist1 && !isRobot) {
                var a1Doc = this._getDoctorById(st.assist1);
                if (a1Doc && a1Doc.scope === 'ext') st.a1Tab = 'ext';
            }

            this.state = st;
            this._mount();
            this._ensureCatalogLoaded();
            this._renderAll();
        },

        openAssistants: function (caseOrId, opts) {
            this.openEdit(caseOrId, 3, opts);
        },

        close: function () {
            if (this._vvSettleTimers && this._vvSettleTimers.length) {
                this._vvSettleTimers.forEach(function (tid) { clearTimeout(tid); });
                this._vvSettleTimers = [];
            }
            if (this._vvHandler) {
                if (global.visualViewport) {
                    global.visualViewport.removeEventListener('resize', this._vvHandler);
                    global.visualViewport.removeEventListener('scroll', this._vvHandler);
                }
                global.removeEventListener('resize', this._vvHandler);
                global.removeEventListener('orientationchange', this._vvHandler);
                this._vvHandler = null;
            }
            if (this._focusOutHandler && this._overlayEl) {
                this._overlayEl.removeEventListener('focusout', this._focusOutHandler);
                this._focusOutHandler = null;
            }
            document.documentElement.style.removeProperty('--app-vh');
            if (this._keyHandler) {
                document.removeEventListener('keydown', this._keyHandler);
                this._keyHandler = null;
            }
            if (this._overlayEl && this._overlayEl.parentNode) {
                this._overlayEl.parentNode.removeChild(this._overlayEl);
            }
            this._overlayEl = null;
            document.body.classList.remove('has-sheet-open');
            if (this._triggerEl && typeof this._triggerEl.focus === 'function') {
                try { this._triggerEl.focus(); } catch (e) {}
            }
            this._triggerEl = null;
            if (typeof this._opts.onClose === 'function') {
                try { this._opts.onClose(); } catch (e) {}
            }
        },

        _isOpen: function () {
            return Boolean(this._overlayEl && document.body.contains(this._overlayEl));
        },

        _q: function (id) {
            return document.getElementById(id);
        },

        _toast: function (msg) {
            if (_Toast() && typeof _Toast().info === 'function') {
                _Toast().info(msg);
                return;
            }
            var el = document.getElementById('usf-toast');
            if (!el) {
                el = document.createElement('div');
                el.id = 'usf-toast';
                el.className = 'ds-toast';
                el.setAttribute('role', 'status');
                el.setAttribute('aria-live', 'polite');
                document.body.appendChild(el);
            }
            el.textContent = msg;
            el.hidden = false;
            clearTimeout(this._toastTimer);
            this._toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
        },

        // ===== DOM Shell Mount =====
        _mount: function () {
            var self = this;
            if (this._overlayEl && this._overlayEl.parentNode) {
                this._overlayEl.parentNode.removeChild(this._overlayEl);
            }
            var wrap = document.createElement('div');
            wrap.className = 'ds-sheet-overlay';
            wrap.id = 'usf-overlay';
            wrap.setAttribute('role', 'dialog');
            wrap.setAttribute('aria-modal', 'true');
            wrap.setAttribute('aria-labelledby', 'usf-title');
            wrap.innerHTML =
                '<div class="ds-sheet" id="usf-sheet">' +
                '  <div class="ds-sheet-head">' +
                '    <div class="ds-sheet-title-row">' +
                '      <div>' +
                '        <h2 class="ds-sheet-title" id="usf-title">Thêm ca mổ mới</h2>' +
                '        <p class="ds-sheet-subtitle" id="usf-subtitle"></p>' +
                '      </div>' +
                '      <button type="button" class="ds-btn-icon" id="usf-btn-close" aria-label="Đóng biểu mẫu">' + ICON_PATHS.close + '</button>' +
                '    </div>' +
                '    <nav class="ds-stepper" id="usf-stepper" aria-label="Tiến trình nhập ca mổ">' +
                '      <button type="button" class="ds-step-btn" data-usf-step="1">' +
                '        <span class="ds-step-num">1</span>' +
                '        <span class="ds-step-label ds-step-label-full">Bệnh nhân &amp; Ngày</span>' +
                '        <span class="ds-step-label ds-step-label-short">BN &amp; Ngày</span>' +
                '      </button>' +
                '      <button type="button" class="ds-step-btn" data-usf-step="2">' +
                '        <span class="ds-step-num">2</span>' +
                '        <span class="ds-step-label ds-step-label-full">Lâm sàng &amp; DVKT</span>' +
                '        <span class="ds-step-label ds-step-label-short">Lâm sàng</span>' +
                '      </button>' +
                '      <button type="button" class="ds-step-btn" data-usf-step="3">' +
                '        <span class="ds-step-num">3</span>' +
                '        <span class="ds-step-label ds-step-label-full">Ê-kíp &amp; Hoàn tất</span>' +
                '        <span class="ds-step-label ds-step-label-short">Ê-kíp</span>' +
                '      </button>' +
                '    </nav>' +
                '  </div>' +
                '  <div class="ds-sheet-body" id="usf-body">' +
                '    <div id="usf-error-banner" class="ds-banner ds-banner-danger" role="alert" hidden></div>' +
                this._step1ShellHtml() +
                this._step2ShellHtml() +
                this._step3ShellHtml() +
                '  </div>' +
                '  <div class="ds-sheet-foot" id="usf-foot"></div>' +
                '</div>';

            document.body.appendChild(wrap);
            document.body.classList.add('has-sheet-open');
            this._overlayEl = wrap;

            this._bindShellEvents();
            this._bindVisualViewport();
        },

        _step1ShellHtml: function () {
            var maxY = currentYear();
            return (
                '<section class="ds-group" id="usf-sec-1" aria-labelledby="usf-sec1-title">' +
                '  <div class="ds-group-head">' +
                '    <h3 class="ds-group-title" id="usf-sec1-title">1. Bệnh nhân &amp; Lịch ngày</h3>' +
                '    <span class="ds-group-hint">Bắt buộc đủ thông tin · Không lưu số hồ sơ bệnh án</span>' +
                '  </div>' +
                '  <div class="ds-row-patient">' +
                '    <div class="ds-field">' +
                '      <label class="ds-label" for="usf-inp-name">Họ và tên bệnh nhân <span class="ds-req">*</span></label>' +
                '      <input id="usf-inp-name" type="text" class="ds-input ds-input-upper" autocomplete="off" autocapitalize="characters" placeholder="VD: NGUYỄN VĂN A" />' +
                '      <p class="ds-help">Tự chuyển IN HOA tiếng Việt · Dò trùng theo Họ tên, Năm sinh và Giới tính.</p>' +
                '    </div>' +
                '    <div class="ds-field">' +
                '      <label class="ds-label" for="usf-inp-birth">Năm sinh <span class="ds-req">*</span></label>' +
                '      <div class="ds-year-age-row">' +
                '        <input id="usf-inp-birth" type="number" inputmode="numeric" min="1900" max="' + maxY + '" class="ds-input ds-is-mono" placeholder="1964" />' +
                '        <span class="ds-age-pill" id="usf-age-pill" aria-live="polite">— tuổi</span>' +
                '      </div>' +
                '    </div>' +
                '    <div class="ds-field">' +
                '      <span class="ds-label">Giới tính <span class="ds-req">*</span></span>' +
                '      <div class="ds-seg" role="group" aria-label="Chọn giới tính">' +
                '        <button type="button" class="ds-seg-btn" data-usf-gender="Nam" aria-pressed="false">Nam</button>' +
                '        <button type="button" class="ds-seg-btn" data-usf-gender="Nữ" aria-pressed="false">Nữ</button>' +
                '      </div>' +
                '    </div>' +
                '  </div>' +
                '  <div id="usf-dup-banner" class="ds-banner ds-banner-warn" role="status" hidden></div>' +
                '  <div class="ds-field">' +
                '    <span class="ds-label">Tính chất lịch mổ <span class="ds-req">*</span></span>' +
                '    <div class="ds-seg ds-seg-4" role="group" aria-label="Chọn tính chất lịch mổ">' +
                '      <button type="button" class="ds-seg-btn" data-usf-stype="chuongtrinh" aria-pressed="true">Chương trình</button>' +
                '      <button type="button" class="ds-seg-btn" data-usf-stype="yeucau" aria-pressed="false">Yêu cầu</button>' +
                '      <button type="button" class="ds-seg-btn" data-usf-stype="bankhan" aria-pressed="false">Bán khẩn</button>' +
                '      <button type="button" class="ds-seg-btn is-robot" data-usf-stype="robot" aria-pressed="false">Robot</button>' +
                '    </div>' +
                '  </div>' +
                '  <div id="usf-robot-intake" class="ds-robot-drawer" hidden>' +
                '    <div class="ds-capacity-bar">' +
                '      <div>' +
                '        <strong id="usf-robot-sys-title">Hệ thống Hinotori · 2 phòng mổ Robot riêng</strong>' +
                '        <p class="ds-help" id="usf-robot-cap-text"></p>' +
                '      </div>' +
                '      <div class="ds-capacity-meter" id="usf-robot-cap-meter" aria-hidden="true"></div>' +
                '    </div>' +
                '    <div id="usf-legacy-davinci-note" class="ds-banner ds-banner-warn" hidden>' +
                '      <div class="ds-banner-head">' + ICON_PATHS.info + '<span>Ca lịch sử trên hệ thống Da Vinci (đã ngưng tiếp nhận ca mới).</span></div>' +
                '    </div>' +
                '    <div class="ds-field">' +
                '      <span class="ds-label">Phòng bệnh hiện tại <span class="ds-req">*</span></span>' +
                '      <div class="ds-chip-row" id="usf-ward-chips" role="group" aria-label="Chọn phòng bệnh"></div>' +
                '    </div>' +
                '    <div class="ds-row-2">' +
                '      <div class="ds-field">' +
                '        <span class="ds-label">Nguồn tiếp nhận <span class="ds-req">*</span></span>' +
                '        <div class="ds-seg ds-seg-3" role="group" aria-label="Chọn nguồn tiếp nhận">' +
                '          <button type="button" class="ds-seg-btn" data-usf-src="tai_khoa" aria-pressed="true">Tại khoa</button>' +
                '          <button type="button" class="ds-seg-btn" data-usf-src="phong_kham" aria-pressed="false">Phòng khám</button>' +
                '          <button type="button" class="ds-seg-btn" data-usf-src="cap_cuu" aria-pressed="false">Cấp cứu</button>' +
                '        </div>' +
                '      </div>' +
                '      <div class="ds-field">' +
                '        <label class="ds-label" for="usf-inp-phone">Số điện thoại liên hệ (tùy chọn)</label>' +
                '        <input id="usf-inp-phone" type="tel" inputmode="tel" class="ds-input ds-is-mono" placeholder="09xxxxxxxx" />' +
                '      </div>' +
                '    </div>' +
                '    <div class="ds-field" id="usf-adm-doc-wrap" hidden>' +
                '      <label class="ds-label" for="usf-inp-adm-doc">Bác sĩ phòng khám cho nhập viện <span class="ds-req">*</span></label>' +
                '      <select id="usf-inp-adm-doc" class="ds-select"></select>' +
                '    </div>' +
                '  </div>' +
                '  <div class="ds-field">' +
                '    <label class="ds-label" for="usf-inp-date">Ngày mổ <span class="ds-req">*</span></label>' +
                '    <div class="ds-day-grid" id="usf-day-chips" role="group" aria-label="Chọn nhanh 7 ngày trong tuần"></div>' +
                '    <input id="usf-inp-date" type="date" class="ds-input ds-is-mono" />' +
                '  </div>' +
                '  <div class="ds-field ds-robot-slot-wrap" id="usf-robot-slot-wrap" data-mp-auto-height="true" hidden>' +
                '    <label class="ds-label">Thứ tự ca Robot (Ca 1 / Ca 2 / Ca 3) <span class="ds-req">*</span></label>' +
                '    <input type="hidden" id="usf-inp-robot-slot" name="robotCaseSlot" value="" />' +
                '    <div class="ds-robot-slot-grid" id="usf-robot-slot-grid" role="group" aria-label="Chọn thứ tự ca Robot"></div>' +
                '    <div class="ds-field-hint" id="usf-robot-slot-hint"></div>' +
                '  </div>' +
                '  <button type="button" class="ds-switch-tile" id="usf-btn-first-case" role="switch" aria-checked="false">' +
                '    <span class="ds-switch-copy">' +
                '      <strong>' + ICON_PATHS.star + ' Ca đầu tiên trong ngày</strong>' +
                '      <span id="usf-first-case-desc"></span>' +
                '    </span>' +
                '    <span class="ds-switch-pill" aria-hidden="true"><span class="ds-switch-thumb"></span></span>' +
                '  </button>' +
                '  <button type="button" class="ds-switch-tile" id="usf-btn-after-16h" role="switch" aria-checked="false" hidden>' +
                '    <span class="ds-switch-copy">' +
                '      <strong>' + ICON_PATHS.clock + ' Mổ sau 16 giờ (&gt;16g)</strong>' +
                '      <span id="usf-after-16h-desc"></span>' +
                '    </span>' +
                '    <span class="ds-switch-pill" aria-hidden="true"><span class="ds-switch-thumb"></span></span>' +
                '  </button>' +
                '</section>'
            );
        },

        _step2ShellHtml: function () {
            return (
                '<section class="ds-group" id="usf-sec-2" aria-labelledby="usf-sec2-title" hidden>' +
                '  <div class="ds-group-head">' +
                '    <h3 class="ds-group-title" id="usf-sec2-title">2. Lâm sàng, Đường mổ &amp; Mã DVKT 2 lớp</h3>' +
                '    <span class="ds-group-hint">Chẩn đoán → Phương pháp → Mã DVKT</span>' +
                '  </div>' +
                '  <div class="ds-banner ds-banner-info">' +
                '    <div class="ds-banner-head">' + ICON_PATHS.info + '<span>Chọn <strong>Chẩn đoán</strong> (và Đường mổ) → chọn gợi ý <strong>Phương pháp</strong> → chạm đúng 1 <strong>Mã DVKT</strong> phù hợp.</span></div>' +
                '  </div>' +
                '  <div class="ds-field">' +
                '    <label class="ds-label" for="usf-inp-diag">Chẩn đoán trước mổ <span class="ds-req">*</span></label>' +
                '    <input id="usf-inp-diag" type="text" class="ds-input" placeholder="VD: Ung thư đại tràng Sigma cT3N1M0, Rò hậu môn phức tạp..." />' +
                '    <div class="ds-chip-row" id="usf-diag-chips" role="group" aria-label="Gợi ý chẩn đoán nhanh"></div>' +
                '  </div>' +
                '  <div class="ds-field" id="usf-approach-wrap">' +
                '    <span class="ds-label">Đường mổ <span class="ds-req">*</span></span>' +
                '    <div class="ds-seg ds-seg-3" role="group" aria-label="Chọn đường mổ">' +
                '      <button type="button" class="ds-seg-btn is-mo" data-usf-approach="mo" aria-pressed="false">Mổ mở</button>' +
                '      <button type="button" class="ds-seg-btn is-noisoi" data-usf-approach="noisoi" aria-pressed="false">Nội soi</button>' +
                '      <button type="button" class="ds-seg-btn is-nsth" data-usf-approach="nsth" aria-pressed="false">Nội soi tiêu hoá</button>' +
                '    </div>' +
                '  </div>' +
                '  <div id="usf-robot-approach-note" class="ds-banner ds-banner-info" hidden>' +
                '    <div class="ds-banner-head">' + ICON_PATHS.robot + '<span>Đường mổ cố định: <strong>Phẫu thuật Robot Hinotori</strong> (tính chất Robot đã chọn ở Bước 1).</span></div>' +
                '    <div id="usf-robot-convert-cta" style="margin-top:8px" hidden><button type="button" id="usf-btn-convert-robot" class="btn btn-secondary btn-sm">🔄 Lên phòng mổ không làm được Robot? Chuyển đổi PP sau mổ</button></div>' +
                '  </div>' +
                '  <div class="ds-field">' +
                '    <label class="ds-label" for="usf-inp-method">Phương pháp phẫu thuật lâm sàng <span class="ds-req">*</span></label>' +
                '    <input id="usf-inp-method" type="text" class="ds-input" placeholder="Gõ hoặc chọn gợi ý phương pháp phù hợp chẩn đoán bên dưới..." />' +
                '    <div class="ds-field">' +
                '      <p class="ds-help" id="usf-method-hint"></p>' +
                '      <div class="ds-chip-row" id="usf-method-chips" role="group" aria-label="Gợi ý phương pháp phẫu thuật" data-mp-auto-height="true"></div>' +
                '    </div>' +
                '  </div>' +
                '  <div class="ds-field" id="usf-dvkt-block">' +
                '    <div class="ds-group-head">' +
                '      <span class="ds-label" id="usf-dvkt-label"></span>' +
                '      <span id="usf-dvkt-badge" class="ds-badge ds-badge-neutral">Chưa chọn mã</span>' +
                '    </div>' +
                '    <input id="usf-inp-dvkt-search" type="search" class="ds-input" placeholder="Tìm nhanh trong toàn bộ danh mục DVKT (mã hoặc tên không dấu)..." aria-label="Tìm nhanh mã DVKT" />' +
                '    <div class="ds-dvkt-list" id="usf-dvkt-list" role="group" aria-label="Danh sách gợi ý Mã DVKT"></div>' +
                '    <div id="usf-outside-wrap" class="ds-field">' +
                '      <button type="button" class="ds-btn ds-btn-warn ds-btn-sm" id="usf-btn-outside" aria-pressed="false">Ngoài danh mục BVBD (trình BCN duyệt sau)</button>' +
                '      <div id="usf-outside-reason-box" data-mp-auto-height="true" hidden>' +
                '        <label class="ds-label" for="usf-inp-outside-reason">Lý do ngoài danh mục (tối thiểu 5 ký tự) <span class="ds-req">*</span></label>' +
                '        <input id="usf-inp-outside-reason" type="text" class="ds-input" placeholder="VD: Kỹ thuật phối hợp chưa có trong danh mục hiện hành" />' +
                '      </div>' +
                '    </div>' +
                '  </div>' +
                '  <div class="ds-field">' +
                '    <label class="ds-label" for="usf-inp-duration">Thời gian dự kiến cuộc mổ (phút) <span class="ds-req">*</span></label>' +
                '    <div class="ds-chip-row" id="usf-dur-chips" role="group" aria-label="Chọn nhanh thời lượng mổ"></div>' +
                '    <div class="ds-dur-bar">' +
                '      <button type="button" class="ds-btn ds-btn-secondary ds-btn-sm" id="usf-dur-minus">−15 phút</button>' +
                '      <input id="usf-inp-duration" type="number" inputmode="numeric" min="10" max="720" class="ds-input ds-dur-input" placeholder="120" />' +
                '      <button type="button" class="ds-btn ds-btn-secondary ds-btn-sm" id="usf-dur-plus">+15 phút</button>' +
                '      <span class="ds-help" id="usf-dur-hint"></span>' +
                '    </div>' +
                '  </div>' +
                '</section>'
            );
        },

        _step3ShellHtml: function () {
            return (
                '<section class="ds-group" id="usf-sec-3" aria-labelledby="usf-sec3-title" hidden>' +
                '  <div class="ds-group-head">' +
                '    <h3 class="ds-group-title" id="usf-sec3-title">3. Ê-kíp phẫu thuật &amp; Đối chiếu phân cột</h3>' +
                '    <span class="ds-group-hint">Không tự điền mặc định BS mổ chính (ca thường)</span>' +
                '  </div>' +
                '  <div class="ds-doc-box">' +
                '    <div class="ds-doc-toolbar">' +
                '      <span class="ds-label" id="usf-main-label">Bác sĩ mổ chính <span class="ds-req">*</span></span>' +
                '      <div class="ds-tab-pair" id="usf-main-tabs" role="tablist" aria-label="Nguồn bác sĩ mổ chính">' +
                '        <button type="button" class="ds-chip" id="usf-tab-khoa" aria-pressed="true">Trong khoa</button>' +
                '        <button type="button" class="ds-chip" id="usf-tab-ext" aria-pressed="false">Ngoài khoa</button>' +
                '      </div>' +
                '    </div>' +
                '    <input id="usf-inp-main-search" type="search" class="ds-input" placeholder="Tìm nhanh bác sĩ mổ chính..." aria-label="Tìm nhanh bác sĩ mổ chính" />' +
                '    <div class="ds-doc-grid" id="usf-main-grid" role="group" aria-label="Danh sách bác sĩ mổ chính"></div>' +
                '    <p class="ds-help" id="usf-robot-main-note" hidden>Hiện hành chỉ <strong>TS. BSCKII. Nguyễn Phú Hữu</strong> đứng PTV chính mổ Robot Hinotori. Cấu hình mở rộng sẵn: <strong>BSCKII. Vũ Khương An</strong> · <strong>BSCKII. Bùi Hồng Minh Hậu</strong>.</p>' +
                '  </div>' +
                '  <div id="usf-col-banner" class="ds-banner ds-banner-info" role="status"></div>' +
                '  <div id="usf-duty-banner" class="ds-banner ds-banner-warn" role="status" hidden></div>' +
                '  <div id="usf-std-assist-wrap" class="ds-doc-box">' +
                '    <div class="ds-doc-toolbar">' +
                '      <span class="ds-label" id="usf-a1-label">Bác sĩ phụ 1 <span class="ds-req">*</span></span>' +
                '      <div class="ds-tab-pair" id="usf-a1-tabs" role="tablist" aria-label="Nguồn bác sĩ phụ 1">' +
                '        <button type="button" class="ds-chip" id="usf-a1-tab-khoa" aria-pressed="true">Trong khoa</button>' +
                '        <button type="button" class="ds-chip" id="usf-a1-tab-ext" aria-pressed="false">Ngoài khoa</button>' +
                '      </div>' +
                '    </div>' +
                '    <input id="usf-inp-a1-search" type="search" class="ds-input" placeholder="Tìm nhanh bác sĩ phụ 1 (tên hoặc khoa)..." aria-label="Tìm nhanh bác sĩ phụ 1" />' +
                '    <div id="usf-std-assist-grid" class="ds-doc-grid" role="group" aria-label="Danh sách bác sĩ phụ 1"></div>' +
                '  </div>' +
                '  <div id="usf-robot-assist-wrap" class="ds-doc-box" hidden>' +
                '    <div class="ds-doc-toolbar">' +
                '      <span class="ds-label">Phân công Phụ 1–4 Robot (BS Minh / BCN)</span>' +
                '    </div>' +
                '    <div id="usf-robot-assist-locked" class="ds-banner ds-banner-info" hidden>' +
                '      <div class="ds-banner-head">' + ICON_PATHS.lock + '<span>Phân công Phụ 1–4 ca Robot do BS Minh / Ban Chủ nhiệm phụ trách.</span></div>' +
                '    </div>' +
                '    <div id="usf-robot-assist-slots"></div>' +
                '  </div>' +
                '  <div class="ds-field">' +
                '    <label class="ds-label" for="usf-inp-notes">Ghi chú dụng cụ / kíp mổ (tùy chọn)</label>' +
                '    <textarea id="usf-inp-notes" class="ds-textarea" placeholder="Yêu cầu dụng cụ đặc biệt, kháng đông, máy cắt nối..."></textarea>' +
                '  </div>' +
                '</section>'
            );
        },

        // ===== Events =====
        _bindVisualViewport: function () {
            var self = this;
            this._vvSettleTimers = [];
            var hasFocusedInputInSheet = function () {
                var sheet = self._q('usf-sheet');
                var active = document.activeElement;
                if (!sheet || !active || !sheet.contains(active)) return false;
                var tag = String(active.tagName || '').toUpperCase();
                return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
            };
            var update = function () {
                var winH = Math.round(global.innerHeight || (global.document && global.document.documentElement ? global.document.documentElement.clientHeight : 0) || 0);
                var vvH = (global.visualViewport && global.visualViewport.height) ? Math.round(global.visualViewport.height) : winH;
                if (!winH && !vvH) return;
                var effectiveH = (!hasFocusedInputInSheet() && winH > 0 && vvH < winH * 0.85) ? winH : vvH;
                if (winH > 0 && effectiveH >= winH - 2) {
                    document.documentElement.style.removeProperty('--app-vh');
                } else {
                    document.documentElement.style.setProperty('--app-vh', effectiveH + 'px');
                }
            };
            update();
            this._vvHandler = update;
            if (global.visualViewport) {
                global.visualViewport.addEventListener('resize', update);
                global.visualViewport.addEventListener('scroll', update);
            }
            global.addEventListener('resize', update);
            global.addEventListener('orientationchange', update);
            this._focusOutHandler = function () {
                self._vvSettleTimers.forEach(function (tid) { clearTimeout(tid); });
                self._vvSettleTimers = [
                    setTimeout(update, 150),
                    setTimeout(update, 350)
                ];
            };
            if (this._overlayEl) {
                this._overlayEl.addEventListener('focusout', this._focusOutHandler);
            }
        },

        _bindShellEvents: function () {
            var self = this;
            var wrap = this._overlayEl;
            if (!wrap) return;

            this._keyHandler = function (ev) {
                if (ev.key === 'Escape' && self._isOpen() && !self.state.saving) {
                    ev.preventDefault();
                    self.close();
                }
            };
            document.addEventListener('keydown', this._keyHandler);

            wrap.addEventListener('click', function (ev) {
                if (ev.target === wrap && !self.state.saving) {
                    self.close();
                }
            });

            this._q('usf-btn-close').addEventListener('click', function () {
                if (!self.state.saving) self.close();
            });

            // Stepper tabs
            wrap.querySelectorAll('[data-usf-step]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    self._onStepNavClick(Number(btn.getAttribute('data-usf-step')));
                });
            });

            // Step 1 inputs (IME-safe Vietnamese NFC uppercase — FEAT-254 / FEAT-337)
            var nameInp = this._q('usf-inp-name');
            var _isNameComposing = false;
            var _applyNameUpper = function (ev, collapseSpaces) {
                var raw = String(nameInp.value || '').normalize('NFC');
                var up = upperVi(collapseSpaces ? raw.trim().replace(/\s+/g, ' ') : raw);
                var pos = nameInp.selectionStart;
                self.state.patientName = up.trim().replace(/\s+/g, ' ');
                if (nameInp.value !== up) {
                    nameInp.value = up;
                    if (!collapseSpaces && pos != null) {
                        try { nameInp.setSelectionRange(pos, pos); } catch (e) {}
                    }
                }
            };
            nameInp.addEventListener('compositionstart', function () {
                _isNameComposing = true;
            });
            nameInp.addEventListener('compositionend', function (ev) {
                _isNameComposing = false;
                _applyNameUpper(ev, false);
                self.state.dupOverrideMode = '';
                self._renderDuplicateBanner();
                self._renderStepperHeader();
            });
            nameInp.addEventListener('blur', function (ev) {
                _isNameComposing = false;
                _applyNameUpper(ev, true);
                self.state.dupOverrideMode = '';
                self.state.dupMatchedIds = [];
                self._renderDuplicateBanner();
                self._renderStepperHeader();
            });
            nameInp.addEventListener('input', function (ev) {
                if (_isNameComposing || (ev && ev.isComposing)) {
                    self.state.patientName = String(nameInp.value || '');
                    return;
                }
                _applyNameUpper(ev, false);
                self.state.dupOverrideMode = '';
                self.state.dupMatchedIds = [];
                self._renderDuplicateBanner();
            });

            this._q('usf-inp-birth').addEventListener('input', function (ev) {
                self.state.birthYear = String(ev.target.value || '').trim();
                self.state.dupOverrideMode = '';
                self.state.dupMatchedIds = [];
                self._renderAgePill();
                self._renderDuplicateBanner();
            });

            wrap.querySelectorAll('[data-usf-gender]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    self.state.gender = btn.getAttribute('data-usf-gender');
                    self.state.dupOverrideMode = '';
                    self._renderStep1();
                });
            });

            wrap.querySelectorAll('[data-usf-stype]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    self._setSurgeryType(btn.getAttribute('data-usf-stype'));
                });
            });

            wrap.querySelectorAll('[data-usf-src]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    self.state.admissionSource = btn.getAttribute('data-usf-src');
                    self._renderRobotIntake();
                });
            });

            this._q('usf-inp-phone').addEventListener('input', function (ev) {
                self.state.phone = ev.target.value;
            });

            this._q('usf-inp-adm-doc').addEventListener('change', function (ev) {
                self.state.admittingDoc = ev.target.value;
            });

            this._q('usf-inp-date').addEventListener('change', function (ev) {
                if (ev.target.value) {
                    if (self.state.date !== ev.target.value) {
                        self.state.dupOverrideMode = '';
                        self.state.dupMatchedIds = [];
                    }
                    self.state.date = ev.target.value;
                    if (self.state.surgeryType === 'robot') self._syncRobotSlotForDate();
                    self._syncAfter16hPolicy();
                    self._renderStep1();
                    self._renderStep3();
                }
            });

            this._q('usf-btn-first-case').addEventListener('click', function () {
                var btn = self._q('usf-btn-first-case');
                if (btn.disabled) return;
                self.state.isFirstCase = !self.state.isFirstCase;
                self._renderFirstCaseSwitch();
            });

            this._q('usf-btn-after-16h').addEventListener('click', function () {
                var btn = self._q('usf-btn-after-16h');
                if (!btn || btn.disabled) return;
                self.state.isAfter16h = !self.state.isAfter16h;
                if (self.state.isAfter16h) self.state.isFirstCase = false;
                self._syncAfter16hPolicy();
                self._renderFirstCaseSwitch();
                self._renderColumnCheck();
            });

            // Step 2 inputs
            this._q('usf-inp-diag').addEventListener('input', function (ev) {
                self.state.diagnosis = ev.target.value;
                self._renderDiagnosisSuggestions();
                self._renderMethodSuggestions();
                self._renderDvktList();
            });

            wrap.querySelectorAll('[data-usf-approach]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    self._setApproach(btn.getAttribute('data-usf-approach'));
                });
            });

            this._q('usf-inp-method').addEventListener('input', function (ev) {
                self.state.method = ev.target.value;
                self._renderMethodSuggestions();
                self._renderDvktList();
            });

            this._q('usf-inp-dvkt-search').addEventListener('input', function (ev) {
                self.state.dvktSearch = ev.target.value;
                self._renderDvktList();
            });

            this._q('usf-btn-outside').addEventListener('click', function () {
                self.state.outsideCatalog = !self.state.outsideCatalog;
                if (self.state.outsideCatalog) {
                    self.state.dvktId = 'OUTSIDE_CATALOG';
                    self.state.dvktCode = '';
                    self.state.dvktOfficialName = '';
                    self.state.dvktClass = '';
                } else {
                    self.state.dvktId = '';
                    self.state.dvktCode = '';
                    self.state.dvktOfficialName = '';
                    self.state.dvktClass = '';
                    self.state.outsideReason = '';
                }
                self._renderStep2();
                self._renderColumnCheck();
                self._renderFooter();
            });

            this._q('usf-inp-outside-reason').addEventListener('input', function (ev) {
                self.state.outsideReason = ev.target.value;
            });

            this._q('usf-inp-duration').addEventListener('input', function (ev) {
                var n = parseInt(ev.target.value, 10);
                self.state.duration = isNaN(n) ? '' : n;
                self._renderDurationChips();
            });

            this._q('usf-dur-minus').addEventListener('click', function () { self._nudgeDuration(-15); });
            this._q('usf-dur-plus').addEventListener('click', function () { self._nudgeDuration(15); });

            // Step 3 inputs
            this._q('usf-tab-khoa').addEventListener('click', function () {
                self.state.docTab = 'khoa';
                self._renderStep3();
            });
            this._q('usf-tab-ext').addEventListener('click', function () {
                self.state.docTab = 'ext';
                self._renderStep3();
            });
            this._q('usf-a1-tab-khoa').addEventListener('click', function () {
                self.state.a1Tab = 'khoa';
                self._renderStep3();
            });
            this._q('usf-a1-tab-ext').addEventListener('click', function () {
                self.state.a1Tab = 'ext';
                self._renderStep3();
            });
            this._q('usf-inp-main-search').addEventListener('input', function (ev) {
                self.state.mainSearch = ev.target.value;
                self._renderStep3();
            });
            this._q('usf-inp-a1-search').addEventListener('input', function (ev) {
                self.state.a1Search = ev.target.value;
                self._renderStep3();
            });
            this._q('usf-inp-notes').addEventListener('input', function (ev) {
                self.state.notes = ev.target.value;
            });
        },

        // ===== State Transitions =====
        _setSurgeryType: function (t) {
            var prevRobot = this.state.surgeryType === 'robot';
            this.state.surgeryType = t;
            if (t === 'robot') {
                this.state.approach = 'robot';
                if (!prevRobot) {
                    this.state.dvktId = '';
                    this.state.dvktCode = '';
                    this.state.dvktOfficialName = '';
                    this.state.dvktClass = '';
                    this.state.outsideCatalog = false;
                    this.state.outsideReason = '';
                    this.state.duration = 180;
                }
                var allowed = this._getAllowedRobotMainIds();
                if (this.state.mainSurgeonId && allowed.indexOf(Number(this.state.mainSurgeonId)) < 0) {
                    this.state.mainSurgeonId = allowed.length === 1 ? allowed[0] : null;
                } else if (!this.state.mainSurgeonId && allowed.length === 1) {
                    var conflicts = this._getDutyConflicts(this.state.date);
                    if (!conflicts.trucKhoa.has(allowed[0])) {
                        this.state.mainSurgeonId = allowed[0];
                    }
                }
                // Select valid Hinotori/legacy slot for date & sync isFirstCase
                if (this.state.assist1) {
                    var prevA1 = this._getDoctorById(this.state.assist1);
                    if (prevA1 && prevA1.scope === 'ext') this.state.assist1 = null;
                }
                this._syncRobotSlotForDate();
            } else if (prevRobot) {
                this.state.robotCaseSlot = '';
                this.state.isFirstCase = false;
                this.state.approach = '';
                this.state.dvktId = '';
                this.state.dvktCode = '';
                this.state.dvktOfficialName = '';
                this.state.dvktClass = '';
                this.state.outsideCatalog = false;
                this.state.outsideReason = '';
                this.state.duration = '';
                this.state.assist2 = null;
                this.state.assist3 = null;
                this.state.assist4 = null;
                this.state.legacyRobotSystem = '';
            }
            this._syncAfter16hPolicy();
            this._renderAll();
        },

        _setApproach: function (ap) {
            this.state.approach = ap;
            this.state.dvktId = '';
            this.state.dvktCode = '';
            this.state.dvktOfficialName = '';
            this.state.dvktClass = '';
            this.state.dvktSearch = '';
            this.state.outsideCatalog = false;
            this.state.outsideReason = '';
            var chips = DURATION_CHIPS[ap] || DURATION_CHIPS.mo;
            if (!this.state.duration || chips.indexOf(Number(this.state.duration)) < 0) {
                this.state.duration = ap === 'nsth' ? 30 : (ap === 'noisoi' ? 120 : 60);
            }
            this._renderStep2();
            this._renderColumnCheck();
            this._renderFooter();
        },

        _nudgeDuration: function (delta) {
            var cur = parseInt(this.state.duration, 10) || (this.state.surgeryType === 'robot' ? 180 : 60);
            this.state.duration = Math.max(10, Math.min(720, cur + delta));
            this._q('usf-inp-duration').value = this.state.duration;
            this._renderDurationChips();
        },

        _onStepNavClick: function (targetStep) {
            if (targetStep < 1 || targetStep > 3) return;
            if (this.state.mode === 'edit') {
                // Edit mode: ALL 3 tab steps are unlocked immediately!
                this._showError([]);
                this.state.step = targetStep;
                this._renderAll();
                this._q('usf-body').scrollTop = 0;
                return;
            }
            // Add mode: sequential locked stepper
            if (targetStep <= this.state.step) {
                this._showError([]);
                this.state.step = targetStep;
                this._renderAll();
                this._q('usf-body').scrollTop = 0;
                return;
            }
            for (var s = this.state.step; s < targetStep; s++) {
                var errs = this.validateStep(s);
                if (errs.length) {
                    this.state.step = s;
                    this._renderAll();
                    this._showError(errs);
                    return;
                }
            }
            this._showError([]);
            this.state.step = targetStep;
            this._renderAll();
            this._q('usf-body').scrollTop = 0;
        },

        // ===== Renderers =====
        _renderAll: function () {
            this._renderStepperHeader();
            this._q('usf-sec-1').hidden = this.state.step !== 1;
            this._q('usf-sec-2').hidden = this.state.step !== 2;
            this._q('usf-sec-3').hidden = this.state.step !== 3;
            this._renderStep1();
            this._renderStep2();
            this._renderStep3();
            this._renderFooter();
        },

        _renderStepperHeader: function () {
            var isEdit = this.state.mode === 'edit';
            this._q('usf-title').textContent = isEdit
                ? 'Chỉnh sửa ca mổ' + (this.state.patientName ? ' — ' + this.state.patientName : '')
                : 'Thêm ca mổ mới';
            this._q('usf-subtitle').textContent = isEdit
                ? 'Sửa tự do cả 3 bước · Lưu cập nhật hiển thị ở mọi bước'
                : 'Bước ' + this.state.step + ' / 3 · Dữ liệu bắt buộc kiểm tra ngay tại chỗ';

            var cur = this.state.step;
            this._overlayEl.querySelectorAll('[data-usf-step]').forEach(function (btn) {
                var s = Number(btn.getAttribute('data-usf-step'));
                var locked = !isEdit && s > cur;
                btn.classList.toggle('is-locked', locked);
                btn.setAttribute('aria-disabled', locked ? 'true' : 'false');
                if (s === cur) {
                    btn.setAttribute('aria-current', 'step');
                    btn.classList.remove('is-done');
                } else {
                    btn.removeAttribute('aria-current');
                    btn.classList.toggle('is-done', !isEdit && s < cur);
                }
            });
        },

        _renderAgePill: function () {
            var y = parseInt(this.state.birthYear, 10);
            var maxY = currentYear();
            var pill = this._q('usf-age-pill');
            pill.textContent = (y >= 1900 && y <= maxY) ? (maxY - y) + ' tuổi' : '— tuổi';
        },

        _renderRobotSlotPicker: function () {
            var self = this;
            var wrap = this._q('usf-robot-slot-wrap');
            var hiddenInp = this._q('usf-inp-robot-slot');
            var grid = this._q('usf-robot-slot-grid');
            var hint = this._q('usf-robot-slot-hint');
            if (!wrap || !hiddenInp || !grid || !hint) return;

            var isRobot = this.state.surgeryType === 'robot';
            wrap.hidden = !isRobot;
            if (!isRobot) {
                hiddenInp.value = '';
                return;
            }

            if (ROBOT_SLOTS.indexOf(this.state.robotCaseSlot) < 0) {
                this.state.robotCaseSlot = this._pickDefaultRobotSlot(
                    this.state.date,
                    (this.state.legacyRobotSystem === 'D' && this.state.editingId) ? 'D' : 'H'
                );
            }
            this.state.isFirstCase = (this.state.robotCaseSlot === 'Ca 1');
            hiddenInp.value = this.state.robotCaseSlot;

            var sys = (this.state.legacyRobotSystem === 'D' && this.state.editingId) ? 'D' : 'H';
            var max = this._robotSlotMaxForSystem(sys);
            var counts = this._robotSlotCountsForDate(this.state.date, sys);
            var isLinkedEdit = Boolean(this.state.editingId && this.state.editingRecord && this.state.editingRecord.robotCaseId);
            var canEditSched = this._canEditRobotSchedule();
            var readOnlyLocked = isLinkedEdit && !canEditSched;

            grid.innerHTML = ROBOT_SLOTS.map(function (slot) {
                var meta = ROBOT_SLOT_META[slot] || { time: '', sub: '' };
                var used = counts[slot] || 0;
                var isSelected = (self.state.robotCaseSlot === slot);
                var isFull = used >= max;
                var disabled = readOnlyLocked || (!isSelected && isFull);
                var statusTxt = isFull && !isSelected ? (used + '/' + max + ' · Đã đủ') : (used + '/' + max + ' phòng');
                return (
                    '<button type="button" class="ds-robot-slot-btn' + (isFull && !isSelected ? ' is-full' : '') + '"' +
                    ' data-usf-rslot="' + slot + '"' +
                    ' aria-pressed="' + (isSelected ? 'true' : 'false') + '"' +
                    (disabled ? ' disabled' : '') + '>' +
                    '  <strong class="ds-robot-slot-title">' + slot + '</strong>' +
                    '  <span class="ds-robot-slot-sub">' + esc(meta.time + ' · ' + meta.sub) + '</span>' +
                    '  <span class="ds-robot-slot-cap">' + esc(statusTxt) + '</span>' +
                    '</button>'
                );
            }).join('');

            grid.querySelectorAll('[data-usf-rslot]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    if (btn.disabled) return;
                    var picked = btn.getAttribute('data-usf-rslot');
                    self.state.robotCaseSlot = picked;
                    self.state.isFirstCase = (picked === 'Ca 1');
                    self._renderRobotSlotPicker();
                });
            });

            if (readOnlyLocked) {
                hint.textContent = 'Chỉ BCN, Điều phối Robot hoặc BS. Minh đổi được Thứ tự ca.';
            } else {
                hint.textContent = 'Ca 1 tự động đánh dấu Ca đầu tiên (tối đa ' + max + ' phòng/ca). Nếu ngăn đã kín, hãy chuyển 1 ca sang ca khác trước.';
            }
        },

        _isMainSurgeonTrucKhoa: function () {
            var mainId = Number(this.state.mainSurgeonId || 0);
            if (!mainId || !this.state.date) return false;
            var conflicts = this._getDutyConflicts(this.state.date);
            return Boolean(conflicts && conflicts.trucKhoa && conflicts.trucKhoa.has(mainId));
        },

        _syncAfter16hPolicy: function () {
            if (this.state.surgeryType !== 'yeucau') {
                this.state.isAfter16h = false;
                return;
            }
            this.state.isFirstCase = false;
            this.state.isAfter16h = this._isMainSurgeonTrucKhoa();
        },

        _renderFirstCaseSwitch: function () {
            this._syncAfter16hPolicy();
            var isRobot = this.state.surgeryType === 'robot';
            var isYc = this.state.surgeryType === 'yeucau';
            var btn = this._q('usf-btn-first-case');
            var desc = this._q('usf-first-case-desc');
            var afterBtn = this._q('usf-btn-after-16h');
            if (afterBtn) {
                afterBtn.hidden = true;
                afterBtn.disabled = true;
                afterBtn.setAttribute('aria-checked', this.state.isAfter16h ? 'true' : 'false');
            }
            if (isRobot || isYc) {
                btn.hidden = true;
                this._renderRobotSlotPicker();
                return;
            }
            btn.hidden = false;
            this._renderRobotSlotPicker();
            var used = this._firstCaseUsed(this.state.date, false);
            var max = FIRST_CASE_MAX_STD;
            var lockedByAfter16h = Boolean(this.state.isAfter16h);
            var locked = lockedByAfter16h || (used.length >= max && !this.state.isFirstCase);
            btn.disabled = locked;
            btn.setAttribute('aria-checked', this.state.isFirstCase ? 'true' : 'false');
            if (lockedByAfter16h) {
                desc.textContent = 'Ca mổ >16g không thể đặt làm Ca đầu tiên trong ngày.';
            } else if (locked) {
                desc.textContent = 'Đã có ca đầu tiên nhóm thường: ' +
                    used.map(function (x) { return upperVi(x.patientName || ''); }).join(', ');
            } else {
                desc.textContent = 'Nhóm Mổ mở / Nội soi / NSTH: còn ' + (max - used.length) + '/' + max + ' ca đầu tiên ngày ' + fmtDateVi(this.state.date) + '.';
            }
        },

        _renderDuplicateBanner: function () {
            var self = this;
            var banner = this._q('usf-dup-banner');
            var hits = this._findDuplicates();
            if (!hits.length) {
                banner.hidden = true;
                return;
            }
            var hit = hits[0];
            this.state.dupMatchedIds = hits.map(function (x) { return x.id; });
            var activeKey = normalizeDupResolutionKey(this.state.dupOverrideMode);
            if (activeKey && DUP_RESOLUTION_META[activeKey]) {
                banner.className = 'ds-banner ds-banner-ok';
                banner.hidden = false;
                banner.innerHTML =
                    '<div class="ds-banner-head"><span>Đã chọn hướng xử lý trùng với ca #' + esc(hit.id) + ' ngày ' + esc(fmtDateVi(hit.date)) + ': <strong>' + esc(DUP_RESOLUTION_META[activeKey].label) + '</strong>.</span></div>' +
                    '<div class="ds-chip-row">' +
                    '  <button type="button" class="ds-chip" data-usf-dup="reset_choice">Đổi lựa chọn</button>' +
                    '</div>';
                var resetBtn = banner.querySelector('[data-usf-dup="reset_choice"]');
                if (resetBtn) {
                    resetBtn.addEventListener('click', function () {
                        self.state.dupOverrideMode = '';
                        self._renderDuplicateBanner();
                    });
                }
                return;
            }

            banner.className = 'ds-banner ds-banner-warn';
            banner.hidden = false;
            banner.innerHTML =
                '<div class="ds-banner-head"><span>Phát hiện trùng Họ tên &amp; Năm sinh trong vòng 365 ngày với ca #' + esc(hit.id) + ' ngày ' + esc(fmtDateVi(hit.date)) + (hit.diagnosis ? ' (' + esc(hit.diagnosis) + ')' : '') + '.</span></div>' +
                '<div class="ds-chip-row">' +
                '  <button type="button" class="ds-chip" data-usf-dup="new_episode_same_patient">' + esc(DUP_RESOLUTION_META.new_episode_same_patient.label) + '</button>' +
                '  <button type="button" class="ds-chip" data-usf-dup="same_admission_multistage">' + esc(DUP_RESOLUTION_META.same_admission_multistage.label) + '</button>' +
                '  <button type="button" class="ds-chip" data-usf-dup="different_patient_same_name">' + esc(DUP_RESOLUTION_META.different_patient_same_name.label) + '</button>' +
                '  <button type="button" class="ds-chip" data-usf-dup="edit_existing">Mở sửa ca đã có</button>' +
                '</div>';

            banner.querySelectorAll('[data-usf-dup]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    var action = btn.getAttribute('data-usf-dup');
                    if (action === 'edit_existing') {
                        if (typeof self._opts.onOpenExisting === 'function') {
                            self._opts.onOpenExisting(hit.id);
                        } else {
                            self.openEdit(hit, 1, self._opts);
                        }
                        return;
                    }
                    self.state.dupOverrideMode = normalizeDupResolutionKey(action) || action;
                    self._renderDuplicateBanner();
                    var chosenMeta = DUP_RESOLUTION_META[self.state.dupOverrideMode];
                    self._toast('Đã xác nhận: ' + (chosenMeta ? chosenMeta.label : action) + '.');
                });
            });
        },

        _renderRobotIntake: function () {
            var self = this;
            var isRobot = this.state.surgeryType === 'robot';
            var box = this._q('usf-robot-intake');
            box.hidden = !isRobot;
            if (!isRobot) return;

            var count = this._robotCountForDate(this.state.date);
            var rem = Math.max(0, ROBOT_MAX_PER_DAY - count);
            var warnNote = count >= ROBOT_STD_WARN_THRESHOLD ? ' · Nhắc tăng cường ca 5–6' : '';
            this._q('usf-robot-cap-text').textContent =
                'Ngày ' + fmtDateVi(this.state.date) + ': đã xếp ' + count + ' / ' + ROBOT_MAX_PER_DAY + ' ca tối đa (còn ' + rem + ' suất trống)' + warnNote + '.';

            var meter = '';
            for (var i = 0; i < ROBOT_MAX_PER_DAY; i++) {
                meter += '<span class="ds-meter-pip' + (i < count ? ' is-filled' : '') + '"></span>';
            }
            this._q('usf-robot-cap-meter').innerHTML = meter;
            this._q('usf-legacy-davinci-note').hidden = (this.state.legacyRobotSystem !== 'D');

            var wardHost = this._q('usf-ward-chips');
            wardHost.innerHTML = this._getWardRooms().map(function (r) {
                return '<button type="button" class="ds-chip" data-usf-ward="' + esc(r) + '" aria-pressed="' + (self.state.wardRoom === r ? 'true' : 'false') + '">' + esc(r) + '</button>';
            }).join('');
            wardHost.querySelectorAll('[data-usf-ward]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    self.state.wardRoom = btn.getAttribute('data-usf-ward');
                    self._renderRobotIntake();
                });
            });

            this._overlayEl.querySelectorAll('[data-usf-src]').forEach(function (btn) {
                btn.setAttribute('aria-pressed', btn.getAttribute('data-usf-src') === self.state.admissionSource ? 'true' : 'false');
            });

            var phoneEl = this._q('usf-inp-phone');
            if (phoneEl.value !== this.state.phone) phoneEl.value = this.state.phone;

            var admWrap = this._q('usf-adm-doc-wrap');
            admWrap.hidden = this.state.admissionSource !== 'phong_kham';
            var admSel = this._q('usf-inp-adm-doc');
            var docs = this._getInternalDoctors().filter(function (d) { return !d.isTrainee; });
            var optsHtml = '<option value="">— Chọn bác sĩ cho nhập —</option>' + docs.map(function (d) {
                return '<option value="' + esc(d.name) + '"' + (self.state.admittingDoc === d.name ? ' selected' : '') + '>' + esc(d.name) + '</option>';
            }).join('');
            if (this.state.admittingDoc && !docs.some(function (d) { return d.name === self.state.admittingDoc; })) {
                optsHtml += '<option value="' + esc(this.state.admittingDoc) + '" selected>' + esc(this.state.admittingDoc) + '</option>';
            }
            admSel.innerHTML = optsHtml;
        },

        _renderStep1: function () {
            var self = this;
            var nameEl = this._q('usf-inp-name');
            if (nameEl.value !== this.state.patientName) nameEl.value = this.state.patientName;
            var birthEl = this._q('usf-inp-birth');
            if (birthEl.value !== this.state.birthYear) birthEl.value = this.state.birthYear;
            this._renderAgePill();

            this._overlayEl.querySelectorAll('[data-usf-gender]').forEach(function (btn) {
                btn.setAttribute('aria-pressed', btn.getAttribute('data-usf-gender') === self.state.gender ? 'true' : 'false');
            });
            this._overlayEl.querySelectorAll('[data-usf-stype]').forEach(function (btn) {
                btn.setAttribute('aria-pressed', btn.getAttribute('data-usf-stype') === self.state.surgeryType ? 'true' : 'false');
            });

            this._renderRobotIntake();

            this._q('usf-inp-date').value = this.state.date;
            var dayHost = this._q('usf-day-chips');
            var days = getWeekDaysForIso(this.state.date);
            dayHost.innerHTML = days.map(function (d) {
                return '<button type="button" class="ds-day-chip" data-usf-date="' + d.iso + '" aria-pressed="' + (self.state.date === d.iso ? 'true' : 'false') + '"><strong>' + d.label + '</strong><span>' + d.short + '</span></button>';
            }).join('');
            dayHost.querySelectorAll('[data-usf-date]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    var picked = btn.getAttribute('data-usf-date');
                    if (self.state.date !== picked) {
                        self.state.dupOverrideMode = '';
                        self.state.dupMatchedIds = [];
                    }
                    self.state.date = picked;
                    if (self.state.surgeryType === 'robot') self._syncRobotSlotForDate();
                    self._syncAfter16hPolicy();
                    self._renderStep1();
                    self._renderStep3();
                });
            });

            this._renderFirstCaseSwitch();
            this._renderDuplicateBanner();
        },

        _renderDiagnosisSuggestions: function () {
            var self = this;
            var diagHost = this._q('usf-diag-chips');
            if (!diagHost) return;
            var res = this._getDiagnosisSuggestions();
            var html = res.items.map(function (d) {
                var active = norm(self.state.diagnosis) === norm(d.label);
                return '<button type="button" class="ds-chip" data-usf-diag="' + esc(d.label) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + esc(d.label) + '</button>';
            }).join('');
            if (!res.filtered && res.total > 8) {
                html += '<button type="button" class="ds-chip" data-usf-diag-toggle="1" aria-pressed="' + (this.state.diagExpanded ? 'true' : 'false') + '">' +
                    (this.state.diagExpanded ? 'Thu gọn' : 'Xem thêm (' + res.total + ')') +
                    '</button>';
            }
            diagHost.innerHTML = html;
            diagHost.querySelectorAll('[data-usf-diag]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    self.state.diagnosis = btn.getAttribute('data-usf-diag');
                    self._q('usf-inp-diag').value = self.state.diagnosis;
                    self._renderDiagnosisSuggestions();
                    self._renderMethodSuggestions();
                    self._renderDvktList();
                });
            });
            var toggleBtn = diagHost.querySelector('[data-usf-diag-toggle]');
            if (toggleBtn) {
                toggleBtn.addEventListener('click', function () {
                    self.state.diagExpanded = !self.state.diagExpanded;
                    self._renderDiagnosisSuggestions();
                });
            }
        },

        _renderMethodSuggestions: function () {
            var self = this;
            var dq = norm(this.state.diagnosis);
            var hintEl = this._q('usf-method-hint');
            var host = this._q('usf-method-chips');

            if (!dq) {
                hintEl.innerHTML = 'Nhập hoặc chọn <strong>Chẩn đoán</strong> ở trên trước để hệ thống gợi ý phương pháp phẫu thuật phù hợp.';
                host.innerHTML = '';
                host.hidden = true;
                return;
            }

            var list = this._getMethodSuggestions();
            if (!list.length) {
                hintEl.innerHTML = 'Chưa có mẫu gợi ý sát cho chẩn đoán này ở đường mổ hiện tại — Bác sĩ có thể nhập trực tiếp tên phương pháp phẫu thuật vào ô trên rồi chọn mã DVKT bên dưới.';
                host.innerHTML = '';
                host.hidden = true;
                return;
            }

            host.hidden = false;
            hintEl.innerHTML = '<strong>Gợi ý phương pháp phẫu thuật phù hợp</strong> (' + list.length + ' kỹ thuật đơn lẻ · chạm để điền nhanh):';
            host.innerHTML = list.map(function (item) {
                var active = self.state.method === item.method;
                return '<button type="button" class="ds-chip" data-usf-method="' + esc(item.method) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + esc(item.method) + '</button>';
            }).join('');
            host.querySelectorAll('[data-usf-method]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    var picked = btn.getAttribute('data-usf-method');
                    self.state.method = picked;
                    self._q('usf-inp-method').value = picked;
                    self.state.dvktId = '';
                    self.state.dvktCode = '';
                    self.state.dvktOfficialName = '';
                    self.state.dvktClass = '';
                    self.state.outsideCatalog = false;
                    self.state.outsideReason = '';
                    self._renderMethodSuggestions();
                    self._renderDvktList();
                    self._renderColumnCheck();
                });
            });
        },

        _renderDvktList: function () {
            var self = this;
            var isRobot = this.state.surgeryType === 'robot';
            var isNsth = this.state.approach === 'nsth';
            var block = this._q('usf-dvkt-block');
            block.hidden = isNsth;
            if (isNsth) return;

            var ap = isRobot ? 'robot' : (this.state.approach || 'mo');
            var top = this._getDvktSuggestions();
            this._q('usf-dvkt-label').innerHTML = isRobot
                ? 'Danh mục 8 Mã DVKT Robot Hinotori <span class="ds-req">*</span>'
                : 'Gợi ý Top-5 Mã DVKT phù hợp phương pháp (chạm chọn 1 mã) <span class="ds-req">*</span>';

            var badge = this._q('usf-dvkt-badge');
            if (this.state.outsideCatalog) {
                badge.className = 'ds-badge ds-badge-warn';
                badge.textContent = 'Ngoài danh mục · Chờ BCN duyệt';
            } else if (this.state.dvktId) {
                badge.className = 'ds-badge ds-badge-ok';
                badge.textContent = 'Đã chọn: ' + (this.state.dvktCode || this.state.dvktId) + (this.state.dvktClass ? ' · ' + this.state.dvktClass : '');
            } else {
                badge.className = 'ds-badge ds-badge-neutral';
                badge.textContent = 'Chưa chọn mã';
            }

            var searchInp = this._q('usf-inp-dvkt-search');
            searchInp.hidden = isRobot;
            if (searchInp.value !== this.state.dvktSearch) searchInp.value = this.state.dvktSearch;

            var listHost = this._q('usf-dvkt-list');
            if (!top.length) {
                listHost.innerHTML = '<p class="ds-help">Không tìm thấy mã DVKT phù hợp từ khóa. Thử xóa bộ lọc tìm kiếm hoặc chọn "Ngoài danh mục BVBD".</p>';
            } else {
                listHost.innerHTML = top.map(function (item) {
                    var active = self.state.dvktId === item.id;
                    return '<button type="button" class="ds-dvkt-opt" data-usf-dvkt="' + esc(item.id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
                        '<span><div class="ds-dvkt-opt-title">' + esc(item.name) + '</div><div class="ds-dvkt-opt-code">' + esc(item.code) + '</div></span>' +
                        '<span class="ds-badge ' + (active ? 'ds-badge-ok' : 'ds-badge-neutral') + '">' + esc(item.cls) + '</span>' +
                        '</button>';
                }).join('');
                listHost.querySelectorAll('[data-usf-dvkt]').forEach(function (btn) {
                    btn.addEventListener('click', function () {
                        var id = btn.getAttribute('data-usf-dvkt');
                        var found = top.find(function (x) { return x.id === id; });
                        if (!found) return;
                        self.state.dvktId = found.id;
                        self.state.dvktCode = found.code;
                        self.state.dvktOfficialName = found.name;
                        self.state.dvktClass = found.rawCls || found.cls;
                        self.state.outsideCatalog = false;
                        self.state.outsideReason = '';
                        self._renderDvktList();
                        self._renderColumnCheck();
                        self._renderFooter();
                    });
                });
            }

            var outWrap = this._q('usf-outside-wrap');
            outWrap.hidden = isRobot || isNsth;
            this._q('usf-btn-outside').setAttribute('aria-pressed', this.state.outsideCatalog ? 'true' : 'false');
            this._q('usf-outside-reason-box').hidden = !this.state.outsideCatalog;
            var reasonInp = this._q('usf-inp-outside-reason');
            if (reasonInp.value !== this.state.outsideReason) reasonInp.value = this.state.outsideReason;

            void ap;
        },

        _renderDurationChips: function () {
            var self = this;
            var key = this.state.surgeryType === 'robot' ? 'robot' : (this.state.approach || 'mo');
            var list = DURATION_CHIPS[key] || DURATION_CHIPS.mo;
            var host = this._q('usf-dur-chips');
            host.innerHTML = list.map(function (m) {
                return '<button type="button" class="ds-chip ds-is-mono" data-usf-dur="' + m + '" aria-pressed="' + (Number(self.state.duration) === m ? 'true' : 'false') + '">' + m + 'p</button>';
            }).join('');
            host.querySelectorAll('[data-usf-dur]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    var m = Number(btn.getAttribute('data-usf-dur'));
                    self.state.duration = m;
                    self._q('usf-inp-duration').value = m;
                    self._renderDurationChips();
                });
            });
            var labelMap = {
                nsth: 'NSTH (15–60p)',
                mo: 'Mổ mở (45–240p)',
                noisoi: 'Nội soi (45–240p)',
                robot: 'Robot Hinotori (120–300p)'
            };
            this._q('usf-dur-hint').textContent = 'Gợi ý theo ' + (labelMap[key] || 'Mổ mở') + '.';
        },

        _renderStep2: function () {
            var self = this;
            var isRobot = this.state.surgeryType === 'robot';
            var diagEl = this._q('usf-inp-diag');
            if (diagEl.value !== this.state.diagnosis) diagEl.value = this.state.diagnosis;
            var methEl = this._q('usf-inp-method');
            if (methEl.value !== this.state.method) methEl.value = this.state.method;

            this._renderDiagnosisSuggestions();

            this._q('usf-approach-wrap').hidden = isRobot;
            this._q('usf-robot-approach-note').hidden = !isRobot;
            var convCta = this._q('usf-robot-convert-cta');
            var convBtn = this._q('usf-btn-convert-robot');
            var canConv = isRobot && this.state.mode === 'edit' && this.state.editingRecord &&
                typeof global.RobotSchedulePage !== 'undefined' &&
                typeof global.RobotSchedulePage.canConvertRobotCase === 'function' &&
                global.RobotSchedulePage.canConvertRobotCase(this.state.editingRecord);
            if (convCta) convCta.hidden = !canConv;
            if (convBtn && canConv) {
                var editRec = this.state.editingRecord;
                convBtn.onclick = function () {
                    self.close();
                    global.RobotSchedulePage.openConvertApproachModal({
                        surgeryId: editRec.id,
                        robotCaseCode: editRec.robotCaseId || ''
                    });
                };
            }
            this._overlayEl.querySelectorAll('[data-usf-approach]').forEach(function (btn) {
                btn.setAttribute('aria-pressed', btn.getAttribute('data-usf-approach') === self.state.approach ? 'true' : 'false');
            });

            this._renderMethodSuggestions();
            this._renderDvktList();

            var durEl = this._q('usf-inp-duration');
            var durStr = this.state.duration === '' ? '' : String(this.state.duration);
            if (durEl.value !== durStr) durEl.value = durStr;
            this._renderDurationChips();
        },

        _renderStep3: function () {
            var self = this;
            var isRobot = this.state.surgeryType === 'robot';
            var conflicts = this._getDutyConflicts(this.state.date);
            var wd = getWeekDaysForIso(this.state.date).find(function (d) { return d.iso === self.state.date; });
            var prioId = wd ? wd.priorityDocId : null;

            this._q('usf-main-tabs').hidden = isRobot;
            this._q('usf-inp-main-search').hidden = isRobot;
            this._q('usf-robot-main-note').hidden = !isRobot;
            this._q('usf-main-label').innerHTML = isRobot
                ? 'Bác sĩ mổ chính Robot <span class="ds-req">*</span>'
                : 'Bác sĩ mổ chính <span class="ds-req">*</span>';
            this._q('usf-tab-khoa').setAttribute('aria-pressed', this.state.docTab === 'khoa' ? 'true' : 'false');
            this._q('usf-tab-ext').setAttribute('aria-pressed', this.state.docTab === 'ext' ? 'true' : 'false');
            var searchEl = this._q('usf-inp-main-search');
            if (searchEl.value !== this.state.mainSearch) searchEl.value = this.state.mainSearch;

            var q = norm(this.state.mainSearch);
            var mainList;
            if (isRobot) {
                var allowed = this._getAllowedRobotMainIds();
                if (this.state.mainSurgeonId && allowed.indexOf(Number(this.state.mainSurgeonId)) < 0) {
                    this.state.mainSurgeonId = allowed.length === 1 && !conflicts.trucKhoa.has(allowed[0]) ? allowed[0] : null;
                }
                mainList = this._getInternalDoctors().filter(function (d) {
                    return allowed.indexOf(d.id) >= 0;
                });
            } else {
                var pool = this.state.docTab === 'ext' ? this._getExternalDoctors() : this._getInternalDoctors().filter(function (d) { return !d.isTrainee; });
                mainList = pool.filter(function (d) {
                    return !q || norm(d.name).indexOf(q) >= 0;
                });
            }

            var mainGrid = this._q('usf-main-grid');
            mainGrid.innerHTML = mainList.map(function (d) {
                var isTK = conflicts.trucKhoa.has(d.id);
                var isTB = conflicts.trucBV.has(d.id);
                var allowTkAfter16h = (self.state.surgeryType === 'yeucau' && isTK);
                var isDisabled = isTK && !allowTkAfter16h;
                var active = Number(self.state.mainSurgeonId) === d.id;
                var colInfo = self._resolveAttendingColumn(d.id, self.state.date);
                var tags = [];
                if (colInfo && colInfo.code) tags.push('Cột ' + colInfo.code);
                if (isRobot) {
                    tags.push(d.id === 1 ? 'PTV chính Robot hiện hành' : 'Cấu hình mở rộng');
                } else if (d.id === prioId) {
                    tags.push('Ưu tiên ngày');
                }
                if (allowTkAfter16h) tags.push('Trực Khoa · Bắt buộc >16g');
                else if (isTK) tags.push('Khóa: Trực Khoa (chỉ mở Mổ Yêu cầu >16g)');
                if (isTB) tags.push('Cảnh báo: Trực BV');
                var extraCls = allowTkAfter16h ? ' is-after16h-req' : (isTB ? ' is-warn' : '');
                return '<button type="button" class="ds-doc-tile' + extraCls + '" data-usf-main="' + d.id + '" aria-pressed="' + (active ? 'true' : 'false') + '"' + (isDisabled ? ' disabled' : '') + '>' +
                    '<span class="ds-doc-name">' + esc(d.name) + '</span>' +
                    '<span class="ds-doc-meta">' + esc(tags.join(' · ') || d.role) + '</span>' +
                    '</button>';
            }).join('') || '<p class="ds-help">Không tìm thấy bác sĩ phù hợp.</p>';

            mainGrid.querySelectorAll('[data-usf-main]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    if (btn.disabled) return;
                    var id = Number(btn.getAttribute('data-usf-main'));
                    self.state.mainSurgeonId = (Number(self.state.mainSurgeonId) === id) ? null : id;
                    if (Number(self.state.assist1) === id) self.state.assist1 = null;
                    if (Number(self.state.assist2) === id) self.state.assist2 = null;
                    if (Number(self.state.assist3) === id) self.state.assist3 = null;
                    if (Number(self.state.assist4) === id) self.state.assist4 = null;
                    self._syncAfter16hPolicy();
                    self._renderFirstCaseSwitch();
                    self._renderStep3();
                    self._renderFooter();
                    self._renderStepperHeader();
                });
            });

            // Standard Assistant 1 (required unless main surgeon is external or approach is NSTH) vs Robot Assistants 1-4
            var stdWrap = this._q('usf-std-assist-wrap');
            var robotWrap = this._q('usf-robot-assist-wrap');
            var stdGrid = this._q('usf-std-assist-grid');
            var a1SearchInp = this._q('usf-inp-a1-search');
            var slotsHost = this._q('usf-robot-assist-slots');
            stdWrap.hidden = isRobot;
            robotWrap.hidden = !isRobot;

            if (!isRobot) {
                if (slotsHost) slotsHost.innerHTML = '';
                var a1Label = this._q('usf-a1-label');
                if (a1Label) {
                    a1Label.innerHTML = this._isAssist1Required()
                        ? 'Bác sĩ phụ 1 <span class="ds-req">*</span>'
                        : 'Bác sĩ phụ 1 <span class="ds-help" style="display:inline;font-weight:400">(tùy chọn — BS ngoài khoa / NSTH)</span>';
                }
                var a1TabKhoa = this._q('usf-a1-tab-khoa');
                var a1TabExt = this._q('usf-a1-tab-ext');
                if (a1TabKhoa) a1TabKhoa.setAttribute('aria-pressed', this.state.a1Tab !== 'ext' ? 'true' : 'false');
                if (a1TabExt) a1TabExt.setAttribute('aria-pressed', this.state.a1Tab === 'ext' ? 'true' : 'false');
                if (a1SearchInp && a1SearchInp.value !== this.state.a1Search) {
                    a1SearchInp.value = this.state.a1Search || '';
                }
                var a1q = norm(this.state.a1Search || '');
                var a1Pool = this.state.a1Tab === 'ext' ? this._getExternalDoctors() : this._getInternalDoctors();
                var assists = a1Pool.filter(function (d) {
                    if (d.id === Number(self.state.mainSurgeonId)) return false;
                    if (!a1q) return true;
                    return norm(d.name).indexOf(a1q) >= 0 || norm(d.role || '').indexOf(a1q) >= 0;
                });
                stdGrid.hidden = false;
                stdGrid.innerHTML = assists.map(function (a) {
                    var isExt = a.scope === 'ext';
                    var isTK = !isExt && conflicts.trucKhoa.has(a.id);
                    var isTB = !isExt && conflicts.trucBV.has(a.id);
                    var active = Number(self.state.assist1) === a.id;
                    var meta = isExt
                        ? (a.role || 'Ngoài khoa')
                        : (a.role + (isTK ? ' · Khóa: Trực Khoa' : (isTB ? ' · Cảnh báo: Trực BV' : '')));
                    return '<button type="button" class="ds-doc-tile' + (isTB ? ' is-warn' : '') + '" data-usf-a1="' + a.id + '" aria-pressed="' + (active ? 'true' : 'false') + '"' + (isTK ? ' disabled' : '') + '>' +
                        '<span class="ds-doc-name">' + esc(a.name) + '</span>' +
                        '<span class="ds-doc-meta">' + esc(meta) + '</span>' +
                        '</button>';
                }).join('') || '<p class="ds-help">Không tìm thấy bác sĩ phụ 1 phù hợp.</p>';
                stdGrid.querySelectorAll('[data-usf-a1]').forEach(function (btn) {
                    btn.addEventListener('click', function () {
                        var aid = Number(btn.getAttribute('data-usf-a1'));
                        self.state.assist1 = (Number(self.state.assist1) === aid) ? null : aid;
                        self._renderStep3();
                        self._renderFooter();
                        self._renderStepperHeader();
                    });
                });
            } else {
                if (stdGrid) stdGrid.innerHTML = '';
                this.state.a1Search = '';
                if (a1SearchInp) a1SearchInp.value = '';
                var canEditRA = this._canEditRobotAssistants();
                this._q('usf-robot-assist-locked').hidden = canEditRA;
                slotsHost.hidden = !canEditRA;
                if (canEditRA) {
                    var slotLabels = {
                        1: 'Phụ 1 (Phú · Quy · Nguyện · Minh Đức · An · Tuyết Minh · Như Đức · Hoan)',
                        2: 'Phụ 2 (Hoan · Tuyết Minh · Như Đức · Minh Khôi)',
                        3: 'Phụ 3 (BSNT năm 2+: Phú · Kiệt · Luân · Khôi · Sang · Thành)',
                        4: 'Phụ 4 (BSNT năm 1: Hiếu · Khánh Duy · Tình · Anh Phương — tùy chọn)'
                    };
                    slotsHost.innerHTML = [1, 2, 3, 4].map(function (slot) {
                        var pickedId = Number(self.state['assist' + slot] || 0);
                        var pickedDoc = pickedId ? self._getDoctorById(pickedId) : null;
                        var pool = self._getRobotAssistPool(slot);
                        return '<div class="ds-field" data-usf-ra-slot="' + slot + '">' +
                            '<span class="ds-label">' + esc(slotLabels[slot]) + (pickedDoc ? ' — ' + esc(pickedDoc.short) : '') + '</span>' +
                            '<div class="ds-chip-row">' +
                            pool.map(function (a) {
                                var isTK = conflicts.trucKhoa.has(a.id);
                                var isTB = conflicts.trucBV.has(a.id);
                                var active = pickedId === a.id;
                                var tag = isTK ? ' (Trực Khoa)' : (isTB ? ' (Trực BV)' : '');
                                return '<button type="button" class="ds-chip' + (isTB && !isTK ? ' is-warn' : '') + '" data-usf-slot="' + slot + '" data-usf-aid="' + a.id + '" aria-pressed="' + (active ? 'true' : 'false') + '"' + (isTK ? ' disabled' : '') + '>' + esc(a.short) + esc(tag) + '</button>';
                            }).join('') +
                            '</div></div>';
                    }).join('');
                    slotsHost.querySelectorAll('[data-usf-slot]').forEach(function (btn) {
                        btn.addEventListener('click', function () {
                            var sNum = Number(btn.getAttribute('data-usf-slot'));
                            var aid = Number(btn.getAttribute('data-usf-aid'));
                            var key = 'assist' + sNum;
                            self.state[key] = (Number(self.state[key]) === aid) ? null : aid;
                            self._renderStep3();
                        });
                    });
                } else {
                    var summary = [1, 2, 3, 4].map(function (s) {
                        var d = self.state['assist' + s] ? self._getDoctorById(self.state['assist' + s]) : null;
                        return 'Phụ ' + s + ': ' + (d ? d.name : '—');
                    }).join(' · ');
                    this._q('usf-robot-assist-locked').querySelector('span').textContent =
                        'Phân công Phụ 1–4 ca Robot do BS Minh / Ban Chủ nhiệm phụ trách. Hiện tại: ' + summary;
                }
            }

            var notesEl = this._q('usf-inp-notes');
            if (notesEl.value !== this.state.notes) notesEl.value = this.state.notes;

            this._renderColumnCheck();
        },

        _renderColumnCheck: function () {
            var self = this;
            var box = this._q('usf-col-banner');
            var warnBox = this._q('usf-duty-banner');
            if (!box || !warnBox) return;

            var doc = this._getDoctorById(this.state.mainSurgeonId);
            if (!doc) {
                box.className = 'ds-banner ds-banner-info';
                box.innerHTML = '<div class="ds-banner-head"><span>Chọn BS mổ chính để đối chiếu ngay với Hạng Mã DVKT Bước 2.</span></div>';
                warnBox.hidden = true;
                return;
            }
            var colInfo = this._resolveAttendingColumn(doc.id, this.state.date);
            var colLabel = colInfo && colInfo.code ? ' (Cột ' + colInfo.code + ')' : '';

            if (this.state.approach === 'nsth' || !this.state.dvktClass || this.state.outsideCatalog) {
                box.className = 'ds-banner ds-banner-info';
                box.innerHTML = '<div class="ds-banner-head"><span>Đã chọn ' + esc(doc.name) + esc(colLabel) + '.</span></div>';
            } else if (this._isOverColumn()) {
                box.className = 'ds-banner ds-banner-warn';
                box.innerHTML = '<div class="ds-banner-head"><span>Vượt cột phẫu thuật: ' + esc(doc.name) + esc(colLabel) + ' thực hiện kỹ thuật hạng ' + esc(this.state.dvktClass) + '. Khuyến nghị bấm Lưu &amp; Sang Duyệt mổ để trình Ban Chủ nhiệm.</span></div>';
            } else {
                box.className = 'ds-banner ds-banner-ok';
                box.innerHTML = '<div class="ds-banner-head"><span>Đúng phân cột: ' + esc(doc.name) + esc(colLabel) + ' phù hợp kỹ thuật hạng ' + esc(this.state.dvktClass) + '.</span></div>';
            }

            var conflicts = this._getDutyConflicts(this.state.date);
            var msgs = [];
            if (this.state.surgeryType === 'yeucau' && conflicts.trucKhoa.has(doc.id)) {
                msgs.push(doc.name + ' đang trực khoa ngày ' + fmtDateVi(this.state.date) + ' — hệ thống tự động gắn nhãn >16g và xếp cuối ngày.');
            }
            if (conflicts.trucBV.has(doc.id)) {
                msgs.push(doc.name + ' đang có lịch Trực BV ngày ' + fmtDateVi(this.state.date) + ' (cảnh báo mềm, vẫn cho phép lưu).');
            }
            [this.state.assist1, this.state.assist2, this.state.assist3, this.state.assist4].forEach(function (aid, idx) {
                if (!aid) return;
                var nid = Number(aid);
                var aDoc = self._getDoctorById(nid);
                if (aDoc && aDoc.scope === 'ext') return;
                if (conflicts.trucBV.has(nid)) {
                    msgs.push('BS phụ ' + (idx + 1) + ' (' + (aDoc ? aDoc.name : '#' + nid) + ') đang có lịch Trực BV ngày ' + fmtDateVi(self.state.date) + '.');
                }
            });
            if (msgs.length) {
                warnBox.hidden = false;
                warnBox.innerHTML = '<div class="ds-banner-head"><span>' + esc(msgs.join(' ')) + '</span></div>';
            } else {
                warnBox.hidden = true;
            }
        },

        _renderFooter: function () {
            var self = this;
            var foot = this._q('usf-foot');
            var isOver = this._isOverColumn();
            var approveCls = isOver ? 'ds-btn ds-btn-warn' : 'ds-btn ds-btn-secondary';
            var disabledAttr = this.state.saving ? ' disabled' : '';

            if (this.state.mode === 'edit') {
                // Edit mode: Lưu cập nhật & Cập nhật & Sang Duyệt mổ visible on ALL 3 steps!
                foot.innerHTML =
                    '<button type="button" class="ds-btn ds-btn-ghost" data-usf-act="cancel"' + disabledAttr + '>Hủy</button>' +
                    '<div class="ds-foot-group">' +
                    '  <button type="button" class="' + approveCls + '" data-usf-act="save-approve"' + disabledAttr + '>Cập nhật &amp; Sang Duyệt mổ</button>' +
                    '  <button type="button" class="ds-btn ds-btn-primary" data-usf-act="save"' + disabledAttr + '>Lưu cập nhật</button>' +
                    '</div>';
            } else if (this.state.step === 1) {
                foot.innerHTML =
                    '<button type="button" class="ds-btn ds-btn-ghost" data-usf-act="cancel"' + disabledAttr + '>Hủy</button>' +
                    '<div class="ds-foot-group">' +
                    '  <button type="button" class="ds-btn ds-btn-primary" data-usf-act="next"' + disabledAttr + '>Tiếp theo: Lâm sàng &amp; DVKT</button>' +
                    '</div>';
            } else if (this.state.step === 2) {
                foot.innerHTML =
                    '<button type="button" class="ds-btn ds-btn-secondary" data-usf-act="prev"' + disabledAttr + '>Quay lại</button>' +
                    '<div class="ds-foot-group">' +
                    '  <button type="button" class="ds-btn ds-btn-primary" data-usf-act="next"' + disabledAttr + '>Tiếp theo: Ê-kíp phẫu thuật</button>' +
                    '</div>';
            } else {
                foot.innerHTML =
                    '<button type="button" class="ds-btn ds-btn-secondary" data-usf-act="prev"' + disabledAttr + '>Quay lại</button>' +
                    '<div class="ds-foot-group">' +
                    '  <button type="button" class="ds-btn ds-btn-secondary" data-usf-act="save-next"' + disabledAttr + '>Lưu &amp; thêm ca tiếp</button>' +
                    '  <button type="button" class="' + approveCls + '" data-usf-act="save-approve"' + disabledAttr + '>Lưu &amp; Sang Duyệt mổ</button>' +
                    '  <button type="button" class="ds-btn ds-btn-primary" data-usf-act="save"' + disabledAttr + '>Lưu lịch mổ</button>' +
                    '</div>';
            }

            foot.querySelectorAll('[data-usf-act]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    var act = btn.getAttribute('data-usf-act');
                    if (act === 'cancel') self.close();
                    else if (act === 'prev') self._onStepNavClick(Math.max(1, self.state.step - 1));
                    else if (act === 'next') self._onStepNavClick(Math.min(3, self.state.step + 1));
                    else if (act === 'save') self.save({});
                    else if (act === 'save-next') self.save({ addNext: true });
                    else if (act === 'save-approve') self.save({ goApproval: true });
                });
            });
        },

        // ===== Validation =====
        _isAssist1Required: function () {
            if (this.state.surgeryType === 'robot') return false;
            if (this.state.approach === 'nsth') return false;
            if (this.state.mainSurgeonId) {
                var mainDoc = this._getDoctorById(this.state.mainSurgeonId);
                if (mainDoc && mainDoc.scope === 'ext') return false;
            }
            return true;
        },

        validateStep: function (stepNum) {
            var errs = [];
            var maxY = currentYear();
            var isRobot = this.state.surgeryType === 'robot';

            if (stepNum === 1) {
                if (!this.state.patientName.trim()) errs.push('Nhập họ tên bệnh nhân');
                var y = parseInt(this.state.birthYear, 10);
                if (!(y >= 1900 && y <= maxY)) errs.push('Nhập năm sinh hợp lệ (1900–' + maxY + ')');
                if (!this.state.gender) errs.push('Chọn giới tính');
                if (!this.state.date) errs.push('Chọn ngày mổ');
                if (isRobot) {
                    var capCount = this._robotCountForDate(this.state.date);
                    var wasSameDayRobot = Boolean(
                        this.state.editingRecord &&
                        this.state.editingRecord.date === this.state.date &&
                        (this.state.editingRecord.approachType === 'robot' || this.state.editingRecord.surgeryType === 'robot')
                    );
                    if (!wasSameDayRobot && capCount >= ROBOT_MAX_PER_DAY) {
                        errs.push('Đã đủ công suất tối đa 6 ca Robot Hinotori ngày ' + fmtDateVi(this.state.date));
                    }
                    if (!this.state.wardRoom) errs.push('Chọn phòng bệnh cho ca Robot');
                    if (this.state.admissionSource === 'phong_kham' && !this.state.admittingDoc) {
                        errs.push('Chọn BS phòng khám cho nhập viện');
                    }
                    var slotVal = String(this.state.robotCaseSlot || '').trim();
                    var slotSys = (this.state.legacyRobotSystem === 'D' && this.state.editingId) ? 'D' : 'H';
                    var slotMax = this._robotSlotMaxForSystem(slotSys);
                    var slotCounts = this._robotSlotCountsForDate(this.state.date, slotSys);
                    if (ROBOT_SLOTS.indexOf(slotVal) < 0) {
                        errs.push('Chọn thứ tự ca Robot (Ca 1, Ca 2 hoặc Ca 3)');
                    } else if ((slotCounts[slotVal] || 0) >= slotMax) {
                        errs.push(slotVal + ' ngày ' + fmtDateVi(this.state.date) + ' đã kín (' + slotCounts[slotVal] + '/' + slotMax + ') — vui lòng chọn ca khác');
                    }
                } else if (this.state.isFirstCase) {
                    var used = this._firstCaseUsed(this.state.date, false);
                    if (used.length >= FIRST_CASE_MAX_STD) {
                        errs.push('Đã hết suất Ca đầu tiên trong ngày cho nhóm thường (1/1)');
                    }
                }
            } else if (stepNum === 2) {
                if (!this.state.diagnosis.trim()) errs.push('Nhập chẩn đoán trước mổ');
                if (!isRobot && !this.state.approach) errs.push('Chọn đường mổ');
                if (!this.state.method.trim()) errs.push('Nhập phương pháp phẫu thuật lâm sàng');
                if (this.state.approach !== 'nsth' && !this.state.dvktId) errs.push('Chạm chọn 1 Mã DVKT phù hợp');
                if (this.state.outsideCatalog && this.state.outsideReason.trim().length < 5) {
                    errs.push('Nhập lý do ngoài danh mục (tối thiểu 5 ký tự)');
                }
                var d = parseInt(this.state.duration, 10);
                if (!(d >= 10 && d <= 720)) errs.push('Chọn hoặc nhập thời gian dự kiến (10–720 phút)');
            } else if (stepNum === 3) {
                var conflicts = this._getDutyConflicts(this.state.date);
                var mainId = Number(this.state.mainSurgeonId || 0);
                if (!mainId) {
                    errs.push('Chọn bác sĩ mổ chính');
                } else if (conflicts.trucKhoa.has(mainId)) {
                    if (this.state.surgeryType !== 'yeucau') {
                        errs.push('BS mổ chính đang có lịch Trực Khoa ngày ' + fmtDateVi(this.state.date));
                    } else if (!this.state.isAfter16h) {
                        errs.push('BS mổ chính trực khoa bắt buộc bật chế độ >16g');
                    }
                }
                if (this.state.isAfter16h && this.state.isFirstCase) {
                    errs.push('Ca mổ >16g không thể đồng thời là Ca đầu tiên trong ngày');
                }
                if (this._isAssist1Required() && !this.state.assist1) {
                    errs.push('Chọn bác sĩ phụ 1');
                }
                var chosen = [this.state.assist1, this.state.assist2, this.state.assist3, this.state.assist4]
                    .map(function (x) { return Number(x || 0); })
                    .filter(Boolean);
                if (mainId && chosen.indexOf(mainId) >= 0) {
                    errs.push('PTV chính và BS phụ không được trùng nhau');
                }
                var uniq = {};
                for (var i = 0; i < chosen.length; i++) {
                    if (uniq[chosen[i]]) {
                        errs.push('Các BS phụ 1–4 không được trùng nhau');
                        break;
                    }
                    uniq[chosen[i]] = true;
                    if (conflicts.trucKhoa.has(chosen[i])) {
                        var aDoc = this._getDoctorById(chosen[i]);
                        if (!aDoc || aDoc.scope !== 'ext') {
                            errs.push((aDoc ? aDoc.name : 'BS #' + chosen[i]) + ' đang Trực Khoa ngày ' + fmtDateVi(this.state.date));
                        }
                    }
                }
            }
            return errs;
        },

        _showError: function (errs) {
            var el = this._q('usf-error-banner');
            if (!el) return;
            if (!errs || !errs.length) {
                el.hidden = true;
                el.innerHTML = '';
                return;
            }
            el.hidden = false;
            var joined = errs.join(' · ').replace(/\.+$/, '');
            el.innerHTML = '<div class="ds-banner-head"><span>Vui lòng hoàn tất: ' + esc(joined) + '.</span></div>';
            try { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
        },

        _showDuplicateConflictError: function (errMsg, detail, saveOpts) {
            var self = this;
            var el = this._q('usf-error-banner');
            if (!el) return;
            var detObj = (detail && detail.details && typeof detail.details === 'object') ? detail.details : (detail || {});
            var matchedCase = detObj.matchedCase || null;
            var allowed = Array.isArray(detObj.allowedResolutions) && detObj.allowedResolutions.length
                ? detObj.allowedResolutions
                : ['new_episode_same_patient', 'same_admission_multistage', 'different_patient_same_name'];
            var cleanMsg = String(errMsg || 'Phát hiện hồ sơ trùng Họ tên & Năm sinh trong vòng 365 ngày.').replace(/\.+$/, '');
            var caseMeta = '';
            if (matchedCase && matchedCase.id != null) {
                caseMeta = ' (Ca #' + esc(matchedCase.id) +
                    (matchedCase.date ? ' · ' + esc(fmtDateVi(matchedCase.date)) : '') +
                    (matchedCase.diagnosis ? ' · ' + esc(matchedCase.diagnosis) : '') + ')';
            }

            var buttonsHtml = allowed.map(function (code) {
                var meta = DUP_RESOLUTION_META[code];
                if (!meta) return '';
                return '<button type="button" class="ds-chip" data-usf-srv-dup="' + esc(code) + '">' + esc(meta.label) + '</button>';
            }).join('');
            if (matchedCase && matchedCase.id != null) {
                buttonsHtml += '<button type="button" class="ds-chip" data-usf-srv-dup="edit_existing">Mở sửa ca đã có</button>';
            }

            el.hidden = false;
            el.innerHTML =
                '<div class="ds-banner-head"><span>' + esc(cleanMsg) + '.' + caseMeta + '</span></div>' +
                '<div class="ds-chip-row">' + buttonsHtml + '</div>';

            el.querySelectorAll('[data-usf-srv-dup]').forEach(function (btn) {
                btn.addEventListener('click', function () {
                    var action = btn.getAttribute('data-usf-srv-dup');
                    if (action === 'edit_existing' && matchedCase && matchedCase.id != null) {
                        if (typeof self._opts.onOpenExisting === 'function') {
                            self._opts.onOpenExisting(matchedCase.id);
                        } else {
                            self.openEdit(matchedCase.id, 1, self._opts);
                        }
                        return;
                    }
                    self.state.dupOverrideMode = normalizeDupResolutionKey(action) || action;
                    if (matchedCase && matchedCase.id != null) {
                        self.state.dupMatchedIds = [matchedCase.id];
                    }
                    self._renderDuplicateBanner();
                    self.save(saveOpts || {});
                });
            });
            try { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
        },

        // ===== Payload & Atomic Save =====
        buildPayload: function () {
            var isRobot = this.state.surgeryType === 'robot';
            var approachType = isRobot ? 'robot' : this.state.approach;
            var actorMeta = null;
            if (_Auth() && typeof _Auth().getSession === 'function') {
                var sess = _Auth().getSession();
                if (sess) {
                    actorMeta = {
                        staffId: sess.staffId || null,
                        username: sess.username || '',
                        name: sess.name || sess.username || '',
                        at: new Date().toISOString()
                    };
                }
            }

            var existing = this.state.editingRecord;
            var payload = {
                patientName: upperVi(this.state.patientName.trim()),
                birthYear: parseInt(this.state.birthYear, 10),
                gender: this.state.gender,
                surgeryType: this.state.surgeryType,
                approachType: approachType,
                date: this.state.date,
                duration: parseInt(this.state.duration, 10),
                isFirstCase: (this.state.surgeryType === 'yeucau') ? false : Boolean(this.state.isFirstCase),
                isAfter16h: (this.state.surgeryType === 'yeucau') ? Boolean(this._isMainSurgeonTrucKhoa()) : false,
                diagnosis: this.state.diagnosis.trim(),
                method: this.state.method.trim(),
                mainSurgeon: Number(this.state.mainSurgeonId),
                assistSurgeon1: this.state.assist1 ? Number(this.state.assist1) : null,
                notes: this.state.notes.trim()
            };

            if (approachType === 'nsth') {
                payload.dvktEntryId = '';
                payload.dvktCode = '';
                payload.dvktOfficialName = '';
                payload.procedureClass = '';
                payload.dvktOutsideReason = '';
            } else {
                payload.dvktEntryId = this.state.dvktId;
                payload.dvktCode = this.state.outsideCatalog ? '' : this.state.dvktCode;
                payload.dvktOfficialName = this.state.outsideCatalog ? '' : this.state.dvktOfficialName;
                payload.procedureClass = this.state.outsideCatalog ? '' : this.state.dvktClass;
                payload.dvktOutsideReason = this.state.outsideCatalog ? this.state.outsideReason.trim() : '';
            }

            if (isRobot) {
                // Keep historical Da Vinci tag only when editing an existing legacy record; new cases strictly Hinotori ('H')
                payload.robotSystem = (this.state.legacyRobotSystem === 'D' && this.state.editingId) ? 'D' : 'H';
                payload.robotCaseSlot = ROBOT_SLOTS.indexOf(this.state.robotCaseSlot) >= 0 ? this.state.robotCaseSlot : 'Ca 1';
                payload.isFirstCase = (payload.robotCaseSlot === 'Ca 1');
                payload.wardRoom = this.state.wardRoom === 'Ngoại trú' ? 'ngoai_tru' : this.state.wardRoom;
                payload.admissionSource = this.state.admissionSource;
                payload.admittingDoctorName = this.state.admissionSource === 'phong_kham' ? this.state.admittingDoc : '';
                payload.phone = this.state.phone.trim();
                payload.assistSurgeon2 = this.state.assist2 ? Number(this.state.assist2) : null;
                payload.assistSurgeon3 = this.state.assist3 ? Number(this.state.assist3) : null;
                payload.assistSurgeon4 = this.state.assist4 ? Number(this.state.assist4) : null;
            }

            if (this.state.dupOverrideMode) {
                var resKey = normalizeDupResolutionKey(this.state.dupOverrideMode) || 'new_episode_same_patient';
                var meta = DUP_RESOLUTION_META[resKey] || DUP_RESOLUTION_META.new_episode_same_patient;
                var matchedId = this.state.dupMatchedIds.length ? this.state.dupMatchedIds[0] : null;
                payload.duplicateOverride = {
                    resolution: resKey,
                    matchedWithId: matchedId,
                    reasonChip: meta.reasonChip,
                    note: meta.note,
                    mode: meta.legacyMode,
                    matchedIds: this.state.dupMatchedIds.slice(),
                    reason: meta.note
                };
            }

            if (this.state.editingId) {
                if (actorMeta) payload.updatedBy = actorMeta;
                if (existing && existing.caseRevision != null) {
                    payload.caseRevision = existing.caseRevision;
                    payload.expectedCaseRevision = existing.caseRevision;
                }
                if (existing && existing.robotSyncMeta && typeof existing.robotSyncMeta === 'object') {
                    payload.robotSyncMeta = existing.robotSyncMeta;
                }
            } else if (actorMeta) {
                payload.createdBy = actorMeta;
            }

            // Guarantee NO admissionId, NO isTestSandboxCase, NO auto-print flags leak; remove robotCaseSlot on non-Robot cases
            delete payload.admissionId;
            if (!isRobot) delete payload.robotCaseSlot;
            delete payload.isTestSandboxCase;
            return payload;
        },

        save: async function (saveOpts) {
            saveOpts = saveOpts || {};
            if (this.state.saving) return;
            this._syncAfter16hPolicy();

            // Validate all 3 steps; auto-jump to FIRST step containing error!
            for (var s = 1; s <= 3; s++) {
                var errs = this.validateStep(s);
                if (errs.length) {
                    if (this.state.step !== s) {
                        this.state.step = s;
                        this._renderAll();
                    }
                    this._showError(errs);
                    return;
                }
            }

            // Require soft resolution if matching duplicate by Name + BirthYear within 365 days
            if (!this.state.dupOverrideMode) {
                var dups = this._findDuplicates();
                if (dups.length) {
                    this.state.step = 1;
                    this._renderAll();
                    this._showError(['Phát hiện trùng Họ tên & Năm sinh trong vòng 365 ngày — vui lòng chọn hướng xử lý ở khung cảnh báo màu vàng']);
                    return;
                }
            }

            this._showError([]);
            var payload = this.buildPayload();
            var editingId = this.state.editingId;
            this.state.saving = true;
            this._renderFooter();

            var res;
            try {
                if (typeof this._opts.onSave === 'function') {
                    res = await this._opts.onSave(payload, { id: editingId, isEdit: Boolean(editingId), saveOpts: saveOpts });
                    if (res === undefined) res = { ok: true };
                } else if (_Store() && typeof _Store().saveSurgeryAtomic === 'function') {
                    res = await _Store().saveSurgeryAtomic(editingId || null, payload);
                } else {
                    var url = editingId
                        ? '/api/surgeries/' + encodeURIComponent(editingId)
                        : '/api/surgeries';
                    var resp = await fetch(url, {
                        method: editingId ? 'PATCH' : 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Idempotency-Key': makeIdempotencyKey()
                        },
                        body: JSON.stringify(payload)
                    });
                    var body = await resp.json().catch(function () { return {}; });
                    res = resp.ok
                        ? { ok: true, result: body }
                        : { ok: false, status: resp.status, detail: body, errors: [{ message: body.error || body.message || ('HTTP ' + resp.status) }], errorCode: body.errorCode || body.code || '' };
                }
            } catch (err) {
                res = { ok: false, errors: [{ message: (err && err.message) || 'Lỗi kết nối máy chủ khi lưu ca mổ' }] };
            }

            this.state.saving = false;
            if (!res || !res.ok) {
                var rawErr = res && res.errors && res.errors[0] && res.errors[0].error;
                var errCode = (res && res.errorCode) || (rawErr && (rawErr.errorCode || rawErr.code)) || '';
                var detail = (res && res.detail) || (rawErr && rawErr.detail) || null;
                var errMsg = (res && res.errors && res.errors[0] && res.errors[0].message) || 'Không thể lưu ca mổ. Vui lòng kiểm tra lại.';
                this._renderFooter();
                if (errCode === 'POTENTIAL_DUPLICATE_CONFIRM_REQUIRED' || errCode === 'DUPLICATE_ACTIVE_ADMISSION_CASE') {
                    this.state.dupOverrideMode = '';
                    this._showDuplicateConflictError(errMsg, detail, saveOpts);
                    return;
                }
                this._showError([errMsg]);
                return;
            }

            var savedId = (res.result && res.result.surgery && res.result.surgery.id != null)
                ? res.result.surgery.id
                : (editingId || null);

            if (typeof this._opts.onSaved === 'function') {
                try { this._opts.onSaved(savedId, res.result || payload, saveOpts); } catch (e) {}
            }

            if (saveOpts.addNext) {
                var keepDate = this.state.date;
                var keepType = this.state.surgeryType;
                this.state = blankState(keepDate);
                this.state.surgeryType = keepType;
                if (keepType === 'robot') {
                    this.state.approach = 'robot';
                    this.state.duration = 180;
                    var allowed = this._getAllowedRobotMainIds();
                    if (allowed.length === 1) this.state.mainSurgeonId = allowed[0];
                }
                this._renderAll();
                this._toast('Đã lưu ca · Sẵn sàng nhập ca tiếp theo ngày ' + fmtDateVi(keepDate));
            } else if (saveOpts.goApproval) {
                this.close();
                if (_App() && typeof _App().navigate === 'function') {
                    _App().navigate('surgery-approval');
                }
                if (savedId != null && _SurgeryApprovalPage() && typeof _SurgeryApprovalPage().openCaseModal === 'function') {
                    setTimeout(function () {
                        _SurgeryApprovalPage().openCaseModal(savedId, { source: 'schedule' });
                    }, 80);
                }
            } else {
                this.close();
                this._toast(editingId ? 'Đã cập nhật ca mổ thành công.' : 'Đã lưu lịch mổ thành công.');
            }
            // Note: NO auto-open / auto-print P.CTXH (A5) after save by design.
        }
    };

    global.UnifiedSurgeryForm = UnifiedSurgeryForm;
})(window);
