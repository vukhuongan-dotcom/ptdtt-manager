// ===== DEPARTMENTAL ONLINE SURGERY APPROVAL MODULE (STEP 1 INTERNAL — ZERO HIS COUPLING) =====
// UI/UX v2 (Crosscheck 31/10):
//  - BƯỚC 1: Role-first "Việc của tôi" queue, 1-row filter chips, sticky date groups, 3-line clickable cards, compact scope banner
//  - BƯỚC 2: 2-column Right Drawer (min(1560px, 96vw) Desktop) / Full-screen Mobile (390px), 3 clinical steps with auto-collapse,
//            Mục 2.4 chip->checklist deduplication (5 independent rows), 3-segment controls, 10s Undo bar, 90-day frequent procedures,
//            sticky safe-area bottom bar with "Trình duyệt (còn N mục)" jump-scroll & Vietnamese 422 error links
//  - BƯỚC 3: BCN 1-Page Executive Summary ("xem ngoại lệ trước"), Risk Flags, Yellow Re-approval Diff, "Duyệt & mở ca kế tiếp", Red returned fields
//  - BƯỚC 4: 6 short labels on Weekly Schedule & PNG export + 1-line bottom legend + direct step deep-linking from Schedule & Bell Notifications
//  - BƯỚC 5: <span aria-hidden="true"> emoji wrappers, >= 44x44px touch targets, zero mobile <select>, >= 13px labels, prefers-reduced-motion

const SAP_ATTENDING_IDS = new Set([1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const SAP_BCN_IDS = new Set([1, 2]);
const SAP_CHIEF_ID = 1;
const SAP_DEPUTY_ID = 2;
const SAP_TRAINEE_IDS = new Set([16, 43, 44, 45, 46, 47, 48, 50]);

const SAP_WARD_ROOMS = ['705', '706', '707', '708', '709', '710', '711', '712', '712A', '718', '719', 'unassigned'];

const SAP_PATHOLOGY_GROUPS = [
    { value: 'benign_anorectal', label: 'Lành tính hậu môn – trực tràng', shortLabel: 'Lành tính HM' },
    { value: 'benign_colorectal_abdominal', label: 'Lành tính đại trực tràng – ổ bụng / HMNT', shortLabel: 'Lành tính ĐTT/HMNT' },
    { value: 'cancer_confirmed', label: 'Ung thư đã xác định GPB', shortLabel: 'Ung thư ĐTT' },
    { value: 'neoplasm_suspected_or_special', label: 'U tân sinh đặc thù / nghi ác chưa GPB', shortLabel: 'U tân sinh đặc thù' },
    { value: 'other_confirmed', label: 'Nhóm bệnh lý khác (ghi rõ)', shortLabel: 'Bệnh lý khác' }
];

const SAP_URGENCY_OPTIONS = [
    { value: 'elective', label: 'Chương trình thường quy', shortLabel: 'Chương trình' },
    { value: 'elective_service', label: 'Mổ yêu cầu / Dịch vụ', shortLabel: 'Mổ yêu cầu' },
    { value: 'semi_urgent', label: 'Bán khẩn (mổ sớm có chuẩn bị)', shortLabel: 'Bán khẩn' },
    { value: 'emergency_exception', label: 'Cấp cứu ngoại lệ', icon: '⚡', shortLabel: 'Cấp cứu ngoại lệ' }
];

// C-04: 13 bệnh lý nội khoa chọn lọc từ Phiếu khám tiền mê BVBD + đặc thù tiêu hóa – gan mật (đã lược bỏ Covid 19)
const SAP_COMORBIDITIES = [
    { value: 'none', label: 'Chưa ghi nhận', exclusive: true },
    { value: 'hypertension', label: 'Tăng huyết áp' },
    { value: 'diabetes', label: 'Đái tháo đường' },
    { value: 'ischemic_heart_cad', label: 'Bệnh tim TMCB / Stent' },
    { value: 'arrhythmia', label: 'Rối loạn nhịp' },
    { value: 'valvular_heart_hf', label: 'Bệnh van tim / Suy tim' },
    { value: 'thyroid_disease', label: 'Bệnh tuyến giáp / Bướu giáp' },
    { value: 'copd_asthma', label: 'COPD / Hen PQ' },
    { value: 'pulmonary_tb_sequelae', label: 'Lao phổi' },
    { value: 'stroke_cva_sequelae', label: 'TBMMN / Đột quỵ cũ' },
    { value: 'ckd', label: 'Bệnh thận mạn' },
    { value: 'cirrhosis', label: 'Xơ gan / Bệnh gan mạn' },
    { value: 'anemia_malnutrition', label: 'Thiếu máu / Suy kiệt' },
    { value: 'other', label: 'Khác' }
];

const SAP_COMORBIDITY_LEGACY_LABELS = {
    cad_stent: 'Bệnh tim TMCB / Stent',
    afib_hf: 'Bệnh van tim / Suy tim'
};

// C-08: Tiền sử ngoại khoa / vô cảm (theo Phiếu khám tiền mê BVBD + đặc thù PTĐTT)
const SAP_SURGICAL_HISTORY_STATUS = [
    { value: 'none', label: 'Chưa từng mổ / vô cảm' },
    { value: 'present', label: 'Có tiền sử mổ / vô cảm' }
];

const SAP_SURGICAL_CATEGORIES = [
    { value: 'prior_colorectal_stoma', label: 'Mổ đại trực tràng / HMNT cũ', requiresScar: true },
    { value: 'prior_abdominal_pelvic', label: 'Mổ ổ bụng – vùng chậu khác', requiresScar: true },
    { value: 'prior_anorectal_perineal', label: 'Mổ hậu môn – tầng sinh môn cũ' },
    { value: 'prior_extra_abdominal', label: 'Mổ ngoài ổ bụng', requiresDetail: true },
    { value: 'prior_anesthesia_or_transfusion_event', label: 'Tai biến GMHS / Truyền máu trước đây', requiresDetail: true, highRisk: true }
];

const SAP_ABDOMINAL_SCAR_TYPES = [
    { value: 'laparoscopic_scar', label: 'Sẹo nội soi cũ' },
    { value: 'open_laparotomy_scar', label: 'Sẹo mổ mở cũ (nguy cơ dính bụng)' }
];

// C-09: Tiền sử dị ứng (TC-21a: Thuốc hoặc Phản vệ bắt buộc ghi rõ tên tác nhân)
const SAP_ALLERGY_STATUS = [
    { value: 'none', label: 'Chưa ghi nhận' },
    { value: 'present', label: 'Có tiền sử dị ứng' }
];

const SAP_ALLERGY_GROUPS = [
    { value: 'drug', label: 'Thuốc (KS / giảm đau / thuốc tê-mê...)' },
    { value: 'food', label: 'Thức ăn' },
    { value: 'latex_antiseptic_other', label: 'Latex / Cồn iod / Băng keo / Cản quang / Khác' }
];

const SAP_ALLERGY_SEVERITIES = [
    { value: 'mild_moderate', label: 'Mề đay / Ngứa / Nhẹ – Trung bình' },
    { value: 'severe_anaphylaxis', label: 'Phản vệ / Phù mạch / Co thắt PQ (Nặng)' }
];

// C-10: Thói quen Rượu bia · Thuốc lá (gói/năm) · Chất gây nghiện (TC-21b, TC-21c)
const SAP_ALCOHOL_OPTIONS = [
    { value: 'none', label: 'Không' },
    { value: 'occasional', label: 'Thỉnh thoảng' },
    { value: 'dependent', label: 'Nghiện / Lệ thuộc rượu' }
];

const SAP_SMOKING_OPTIONS = [
    { value: 'no', label: 'Không' },
    { value: 'current', label: 'Đang hút' },
    { value: 'former', label: 'Đã ngưng' }
];

const SAP_PACK_YEAR_PRESETS = [5, 10, 20, 30];

const SAP_SUBSTANCE_OPTIONS = [
    { value: 'no', label: 'Không' },
    { value: 'yes', label: 'Có' }
];

const SAP_ANTITHROMBOTIC_MODES = [
    { value: 'none_confirmed', label: 'Không dùng thuốc chống huyết khối' },
    { value: 'continued_per_plan', label: 'Tiếp tục duy trì theo hội chẩn' },
    { value: 'held_per_plan', label: 'Đã ngưng đủ ngày theo kế hoạch' },
    // Lựa chọn dự trữ (shelved: true) — tạm cất trên giao diện, giữ nguyên 100% schema & logic để bật lại sau này khi Khoa sử dụng
    { value: 'bridging_per_plan', label: 'Bắc cầu Heparin / LMWH', shelved: true },
    { value: 'unheld_urgent_risk', label: 'Chưa ngưng đủ ngày (chỉ bán khẩn/cấp cứu)' }
];

const SAP_BLOOD_DEVICES = [
    { value: 'basic_instruments_only', label: 'Chỉ dụng cụ cơ bản', exclusive: true },
    { value: 'prbc_reserved', label: 'Dự trù Hồng cầu lắng' },
    { value: 'ffp_platelets_reserved', label: 'Dự trù Huyết tương / Tiểu cầu' },
    { value: 'circular_linear_stapler', label: 'Stapler vòng / thẳng' },
    { value: 'longo_stapler', label: 'Máy bấm Longo' },
    { value: 'laser_rfa', label: 'Laser / RFA' },
    { value: 'energy_device', label: 'Dao siêu âm / LigaSure' },
    { value: 'mesh', label: 'Lưới nhân tạo (Mesh)' },
    { value: 'icg', label: 'Huỳnh quang ICG' },
    { value: 'robot_instruments', label: 'Dụng cụ Robot' },
    { value: 'other_device', label: 'Vật tư đặc thù khác' }
];

const SAP_STOMA_PLANS = [
    { value: 'no_stoma', label: 'Không mở HMNT' },
    { value: 'protective_temp_stoma_risk', label: 'Dự kiến / Nguy cơ mở HMNT bảo vệ tạm thời' },
    { value: 'planned_permanent_stoma', label: 'Mở HMNT vĩnh viễn theo kế hoạch' },
    { value: 'stoma_closure', label: 'Đóng hậu môn nhân tạo' },
    { value: 'other_stoma_plan', label: 'Phương án HMNT khác' }
];

// Mục 2.4 (BS. An duyệt): CK-03, CK-05, CK-07 tự động đồng bộ từ Bước ② ("✓ theo mục ②").
// Bảng kiểm Bước ③ chỉ hiển thị 5 mục độc lập (3 mục chung + 2 mục BS chính).
const SAP_CK_INDEPENDENT_ITEMS = [
    {
        code: 'CK-01',
        title: 'Xét nghiệm tiền phẫu & đông máu',
        desc: 'Huyết học, sinh hóa, đông máu đạt ngưỡng an toàn mổ hoặc đã có kế hoạch điều chỉnh.',
        attendingOnly: false,
        allowNotApplicable: false,
        allowNotIndicatedWithReason: true,
        naState: 'not_indicated',
        naShortLabel: 'Không chỉ định'
    },
    {
        code: 'CK-02',
        title: 'Tiền mê & cận lâm sàng tim phổi',
        desc: 'Khám tiền mê và các thăm dò tim phổi theo chỉ định.',
        attendingOnly: false,
        hasSubChecks: true,
        allowNotApplicable: false,
        naState: 'not_indicated',
        naShortLabel: 'Không chỉ định'
    },
    {
        code: 'CK-06',
        title: 'Chuẩn bị ruột, ERAS & đánh dấu vị trí HMNT',
        desc: 'Y lệnh chuẩn bị đại tràng – hậu môn (hoặc ERAS) và đánh dấu vị trí HMNT dự kiến.',
        attendingOnly: false,
        allowNotApplicable: true,
        naState: 'not_indicated',
        naShortLabel: 'Không chỉ định'
    },
    {
        code: 'CK-04',
        title: 'Phim chụp & kết quả nội soi gốc',
        desc: 'Bác sĩ mổ chính trực tiếp kiểm tra hình ảnh MRI, CT, nội soi gốc được chỉ định.',
        attendingOnly: true,
        allowMinorAnorectalNA: true,
        naState: 'not_applicable',
        naShortLabel: 'Không áp dụng'
    },
    {
        code: 'CK-08',
        title: 'Tư vấn tiền phẫu & cam kết phẫu thuật',
        desc: 'Bác sĩ mổ chính giải thích phương pháp, nguy cơ tai biến / mở HMNT và hoàn tất ký cam kết.',
        attendingOnly: true,
        allowNotApplicable: false,
        naState: 'not_applicable',
        naShortLabel: 'Không áp dụng'
    }
];

const SAP_SUBCHECK_LABELS = {
    preAnesthesiaExam: 'Khám tiền mê',
    ecg: 'ECG',
    chestImaging: 'X-quang ngực',
    echo: 'Siêu âm tim'
};

const SAP_RETURN_FEEDBACK_CHIPS = [
    'Thiếu khám tiền mê / thăm dò tim phổi',
    'Chưa khai thác / ghi rõ tiền sử dị ứng, mổ cũ hoặc thói quen',
    'Chưa rõ kế hoạch ngưng/duy trì thuốc chống huyết khối',
    'Thiếu MRI vùng chậu / đánh giá CRM hoặc đường rò',
    'Cần hội chẩn liên chuyên khoa / MDT trước mổ',
    'Đề nghị điều chỉnh PTV chính phù hợp cột phẫu thuật',
    'Chưa xác nhận dự trù máu / stapler / thiết bị Robot',
    'Khác'
];

const SAP_HOLD_CATEGORIES = [
    { value: 'clinical_change', label: 'Diễn tiến lâm sàng mới (sốt, nhiễm trùng...)' },
    { value: 'anesthesia_hold', label: 'Tiền mê / Gây mê đề nghị tối ưu nội khoa' },
    { value: 'missing_blood_or_device', label: 'Thiếu máu dự trù hoặc thiết bị đặc thù' },
    { value: 'patient_declined_or_deferred', label: 'Người bệnh / Gia đình xin dời lịch' },
    { value: 'or_capacity_hold', label: 'Điều phối phòng mổ / Quá tải lịch' },
    { value: 'other', label: 'Lý do khác (ghi rõ)' }
];

const SAP_SIMULATOR_ROLES = [
    { staffId: 0, label: 'Thực thi thật: Tài khoản hiện tại' },
    { staffId: 1, label: 'Giả lập [TEST]: TS. BSCKII. Nguyễn Phú Hữu (Trưởng khoa #1)' },
    { staffId: 2, label: 'Giả lập [TEST]: BSCKII. Vũ Khương An (Phó Trưởng khoa #2)' },
    { staffId: 4, label: 'Giả lập [TEST]: BS chính Cột ĐB (#4)' },
    { staffId: 6, label: 'Giả lập [TEST]: BS chính Cột I (#6)' },
    { staffId: 8, label: 'Giả lập [TEST]: BS chính Cột II (#8)' },
    { staffId: 10, label: 'Giả lập [TEST]: BS chính Cột III (#10)' },
    { staffId: 44, label: 'Giả lập [TEST]: BS học viên / BSNT (#44)' },
    { staffId: 3, label: 'Giả lập [TEST]: ThS. ĐD. Nguyễn Thị Ngọc Thùy (ĐD Trưởng #3)' }
];

// BƯỚC 2.10: Ánh xạ toàn diện mã lỗi 422 / blockingReasons máy chủ sang tiếng Việt tự nhiên + mục nhảy tới
const SAP_GATE_REASON_MAP = {
    'C-01_WARD_ROOM_UNCONFIRMED': { step: 1, fieldId: 'sap-f-ward-room', label: 'Chưa chọn buồng bệnh điều trị' },
    'PATHOLOGY_GROUP_UNCONFIRMED': { step: 1, fieldId: 'sap-f-pathology-group', label: 'Chưa chọn nhóm bệnh lý chuyên khoa' },
    'OTHER_PATHOLOGY_NOTE_REQUIRED': { step: 1, fieldId: 'sap-f-pathology-group', label: 'Chưa ghi rõ chi tiết nhóm bệnh lý khác (tối thiểu 10 ký tự)' },
    'CATALOG_ENTRY_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa chọn kỹ thuật mổ trong Danh mục DVKT phẫu thuật BVBD (321 kỹ thuật)' },
    'UNCLASSIFIED_NOTE_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi chú hạng dự kiến cho kỹ thuật chưa phân loại' },
    'OVER_COLUMN_NOT_ALLOWED_ELECTIVE': { step: 1, fieldId: 'sap-f-catalog', label: 'Theo QĐ 1073/QĐ-BVBD & Bảng xếp cột BS 2026: Ca mổ chương trình / yêu cầu phải đúng cột phẫu thuật của BS chính' },
    'OVER_COLUMN_EXCEEDS_MAX_ONE_STEP': { step: 1, fieldId: 'sap-f-catalog', label: 'Theo quy ước điều phối nội bộ tại Khoa: Ca mổ bán khẩn khi thiếu nhân sự cột trên chỉ được BCN cân nhắc tối đa +01 cột' },
    'OVER_COLUMN_JUSTIFICATION_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi lý do xin vượt +01 cột cho ca bán khẩn theo quy ước điều phối nội bộ tại Khoa để BCN cân nhắc' },
    'SEMI_URGENT_REASON_REQUIRED': { step: 1, fieldId: 'sap-f-urgency', label: 'Chưa ghi lý do lâm sàng mổ bán khẩn' },
    'ROBOT_CERTIFICATION_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'BS mổ chính chưa có trong danh sách chứng nhận phẫu thuật Robot tại khoa' },
    'MISSING_COORDINATING_ATTENDING': { step: 1, fieldId: 'sap-f-coord-attending', label: 'Chưa chọn BS chính Khoa PTĐTT phụ trách phối hợp cho PTV ngoài khoa' },
    'C-04_COMORBIDITIES_UNCONFIRMED': { step: 2, fieldId: 'sap-f-comorbidities', label: 'Chưa xác nhận tiền sử bệnh lý nội khoa' },
    'C-04_OTHER_NOTE_REQUIRED': { step: 2, fieldId: 'sap-f-comorbidities', label: 'Chưa ghi rõ tên bệnh nền nội khoa khác (tối thiểu 3 ký tự)' },
    'C-08_SURGICAL_HISTORY_UNCONFIRMED': { step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa xác nhận tiền sử ngoại khoa / vô cảm' },
    'C-08_SURGICAL_CATEGORIES_REQUIRED': { step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa chọn phân nhóm tiền sử phẫu thuật / vô cảm' },
    'C-08_SURGICAL_CATEGORY_REQUIRED': { step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa chọn phân nhóm tiền sử phẫu thuật / vô cảm' },
    'C-08_ABDOMINAL_SCAR_REQUIRED': { step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa chọn loại sẹo mổ bụng cũ (Sẹo nội soi cũ / Sẹo mổ mở cũ)' },
    'C-08_SURGICAL_DETAIL_REQUIRED': { step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa ghi rõ chi tiết phẫu thuật ngoài ổ bụng hoặc tai biến GMHS / truyền máu cũ' },
    'C-09_ALLERGY_HISTORY_UNCONFIRMED': { step: 2, fieldId: 'sap-f-allergy-history', label: 'Chưa xác nhận tiền sử dị ứng' },
    'C-09_ALLERGY_GROUP_REQUIRED': { step: 2, fieldId: 'sap-f-allergy-history', label: 'Chưa chọn nhóm tác nhân dị ứng (Thuốc / Thức ăn / Latex – Khác)' },
    'C-09_ALLERGY_SEVERITY_REQUIRED': { step: 2, fieldId: 'sap-f-allergy-history', label: 'Chưa chọn mức độ phản ứng dị ứng' },
    'ALLERGY_DETAIL_REQUIRED': { step: 2, fieldId: 'sap-f-allergy-history', label: 'Bắt buộc ghi rõ tên thuốc / tác nhân dị ứng khi có dị ứng Thuốc hoặc Phản vệ nặng' },
    'C-10_SOCIAL_HABITS_UNCONFIRMED': { step: 2, fieldId: 'sap-f-social-habits', label: 'Chưa xác nhận đủ thói quen (Rượu bia, Hút thuốc lá, Chất gây nghiện)' },
    'SMOKING_PACK_YEARS_REQUIRED': { step: 2, fieldId: 'sap-f-social-habits', label: 'Chưa nhập số gói/năm hút thuốc lá (hoặc chọn Chưa rõ số gói/năm)' },
    'SUBSTANCE_DETAIL_REQUIRED': { step: 2, fieldId: 'sap-f-social-habits', label: 'Bắt buộc ghi rõ loại chất gây nghiện và tình trạng hiện tại' },
    'CK-03_HIGH_RISK_HISTORY_PLAN_REQUIRED': { step: 2, fieldId: 'sap-f-high-risk-plan', label: 'Tiền sử nguy cơ cao bắt buộc BS chính ghi kế hoạch phối hợp GMHS / dự phòng tiền phẫu' },
    'C-05_ANTITHROMBOTIC_UNCONFIRMED': { step: 2, fieldId: 'sap-f-antithrombotic', label: 'Chưa xác nhận kế hoạch thuốc chống huyết khối' },
    'ANTITHROMBOTIC_DETAILS_REQUIRED': { step: 2, fieldId: 'sap-f-antithrombotic', label: 'Chưa nhập đủ tên thuốc, liều cuối và chuyên khoa duyệt cho thuốc chống huyết khối' },
    'UNHELD_DRUG_NOT_FOR_ELECTIVE': { step: 2, fieldId: 'sap-f-antithrombotic', label: 'Thuốc chống huyết khối chưa ngưng đủ ngày không được trình mổ chương trình thường quy' },
    'C-06_BLOOD_DEVICES_UNCONFIRMED': { step: 2, fieldId: 'sap-f-blood-devices', label: 'Chưa xác nhận dự trù máu và thiết bị đặc thù' },
    'C-07_STOMA_UNCONFIRMED': { step: 2, fieldId: 'sap-f-stoma', label: 'Chưa xác nhận kế hoạch hậu môn nhân tạo (HMNT)' },
    'B1_FISTULA_CLASSIFICATION_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa phân loại bệnh lý hậu môn / đường rò' },
    'B1_FISTULA_IMAGING_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa xác nhận hình ảnh học đường rò trước mổ (MRI / siêu âm)' },
    'B1_COMPLEX_FISTULA_MISSING_MRI_REASON': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do rò hậu môn phức tạp chưa chụp MRI đường rò' },
    'B2_DISTAL_LIMB_CHECK_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa xác nhận kiểm tra lưu thông đầu dưới trước đóng HMNT' },
    'B2_SUBTYPE_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn phân nhóm bệnh lành tính đại trực tràng – ổ bụng' },
    'B2_BOWEL_PREP_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn kế hoạch chuẩn bị đại tràng' },
    'B3_TUMOR_LOCATION_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn vị trí khối u đại trực tràng – ống hậu môn' },
    'B3_HISTOLOGY_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn kết quả giải phẫu bệnh trước mổ' },
    'B3_CLINICAL_STAGE_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn đủ phân giai đoạn lâm sàng (cT, cN, cM)' },
    'B3_UNKNOWN_STAGE_NOTE_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do chọn giai đoạn Tx / Nx / Mx' },
    'CANCER_RECTAL_CRM_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Ung thư trực tràng / ống HM bắt buộc xác nhận diện cắt vòng quanh (CRM) trên MRI chậu' },
    'B3_CRM_NOTE_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do chưa đánh giá được MRI tiểu khung (CRM)' },
    'B3_MULTIMODAL_STATUS_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn tình trạng điều trị đa mô thức trước mổ' },
    'B3_MDT_STATUS_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa xác nhận hội chẩn Ung bướu / MDT' },
    'B4_CATEGORY_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn phân nhóm u tân sinh đặc thù' },
    'B4_BIOPSY_STATUS_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn tình trạng sinh thiết trước mổ' },
    'B4_MISSING_BIOPSY_REASON_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do chưa có giải phẫu bệnh dương tính trước mổ' },
    'B4_EXTENT_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn đánh giá mức độ lan rộng trên CT/MRI' },
    'B4_MDT_STATUS_REQUIRED': { step: 2, fieldId: 'sap-f-context-module', label: 'Chưa xác nhận hội chẩn chuyên môn cho u đặc thù' },
    'CK-01_NOT_INDICATED_REASON_REQUIRED': { step: 3, fieldId: 'sap-ck-row-CK-01', label: 'Chưa ghi lý do không chỉ định xét nghiệm tiền phẫu' },
    'CK-02_PREANESTHESIA_UNVERIFIED': { step: 3, fieldId: 'sap-ck-row-CK-02', label: 'Chưa xác nhận Khám tiền mê' },
    'CK-02_ecg_UNVERIFIED': { step: 3, fieldId: 'sap-ck-row-CK-02', label: 'Chưa xác nhận trạng thái Điện tâm đồ (ECG)' },
    'CK-02_chestImaging_UNVERIFIED': { step: 3, fieldId: 'sap-ck-row-CK-02', label: 'Chưa xác nhận trạng thái X-quang ngực' },
    'CK-02_echo_UNVERIFIED': { step: 3, fieldId: 'sap-ck-row-CK-02', label: 'Chưa xác nhận trạng thái Siêu âm tim' },
    'CK-04_IMAGING_REQUIRED_FOR_CASE': { step: 3, fieldId: 'sap-ck-row-CK-04', label: 'Ca mổ này bắt buộc BS chính kiểm tra Phim chụp / nội soi gốc (không được chọn Không áp dụng)' },
    'CK-05_REQUIRED_FOR_NEOPLASM': { step: 2, fieldId: 'sap-f-context-module', label: 'BS chính chưa xác nhận đầy đủ Giải phẫu bệnh & Giai đoạn u ở Bước ②' },
    'CK-05_NA_ONLY_FOR_BENIGN': { step: 2, fieldId: 'sap-f-context-module', label: 'Nhóm bệnh này cần BS chính xác nhận thông tin chuyên môn ở Bước ②' },
    'CUSTOM_PROCEDURE_NAME_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi tên kỹ thuật ngoài Danh mục DVKT phẫu thuật BVBD (5–240 ký tự)' },
    'CUSTOM_REASON_CHIP_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa chọn lý do chọn kỹ thuật ngoài Danh mục DVKT phẫu thuật BVBD' },
    'CUSTOM_PROPOSED_CLASS_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa chọn hạng phẫu thuật tự đề xuất' },
    'CUSTOM_PROCEDURE_VERIFICATION_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Kỹ thuật ngoài Danh mục DVKT phẫu thuật BVBD bắt buộc Ban Chủ nhiệm xác minh hạng kỹ thuật chính thức trước khi duyệt' },
    'VERIFIED_BASIS_NOTE_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi chú căn cứ xác minh hạng kỹ thuật của BCN' },
    'EXTERNAL_PRIVILEGE_CONFIRM_REQUIRED': { step: 1, fieldId: 'sap-f-catalog', label: 'Chưa tích xác nhận đối chiếu quyền mổ của PTV ngoài khoa' },
    'STALE_ATTENDING_REVERIFY_REQUIRED': { step: 3, fieldId: 'sap-step-card-3', label: 'Dữ liệu vừa thay đổi — cần BS chính xác nhận lại các mục chịu ảnh hưởng' },
    'PROXY_SUBMIT_REASON_REQUIRED': { step: 3, fieldId: 'sap-step-card-3', label: 'Chưa chọn lý do trình thay Bác sĩ mổ chính' }
};

const SAP_CUSTOM_REASON_CHIPS = [
    { value: 'combined_multiorgan', label: 'Phối hợp đa tạng / liên chuyên khoa' },
    { value: 'modified_technique', label: 'Biến thể kỹ thuật cải biên' },
    { value: 'not_in_dm309_yet', label: 'Kỹ thuật mới chưa cập nhật DM 309' },
    { value: 'other', label: 'Lý do khác (ghi rõ)' }
];

const SAP_PROPOSED_CLASS_CHIPS = [
    { value: 'PT-ĐB', label: 'PT-ĐB' },
    { value: 'PT-I', label: 'PT-I' },
    { value: 'PT-II', label: 'PT-II' },
    { value: 'PT-III', label: 'PT-III' },
    { value: 'unclassified', label: 'Chưa rõ hạng' }
];

const SAP_VERIFIED_BASIS_CHIPS = [
    { value: 'tt50_by_analogy', label: 'Đối chiếu tương đương TT 50/2014/TT-BYT' },
    { value: 'bvbd_privilege_decision', label: 'Theo QĐ phân quyền kỹ thuật BV Bình Dân' },
    { value: 'joint_specialty_board', label: 'Biên bản hội chẩn liên chuyên khoa' },
    { value: 'other_note', label: 'Căn cứ khác (ghi rõ)' }
];

const SAP_PROXY_REASON_CHIPS = [
    { value: 'main_surgeon_in_or', label: 'BS mổ chính đang trong phòng mổ' },
    { value: 'main_surgeon_in_clinic', label: 'BS mổ chính đang ngồi phòng khám' },
    { value: 'main_surgeon_on_leave_or_duty', label: 'BS mổ chính đi công tác / nghỉ trực' },
    { value: 'other', label: 'Lý do khác (ghi rõ)' }
];

// SurgiLog-inspired Site-Locked TNM Card Definitions (AJCC 8th Ch.20 Colorectal & AJCC v9 2023 Anal Canal SCC)
const SAP_TNM_CARD_DEFS = {
    AJCC_8_CH20_COLORECTAL: {
        editionTitle: 'AJCC 8th Edition (Chương 20 — Đại trực tràng)',
        T: [
            { code: 'Tis', desc: 'Carcinoma tại chỗ (nội biểu mô hoặc xâm lấn lớp đệm lamina propria)' },
            { code: 'T1', desc: 'U xâm lấn lớp dưới niêm mạc (submucosa)' },
            { code: 'T2', desc: 'U xâm lấn lớp cơ riêng (muscularis propria)' },
            { code: 'T3', desc: 'U xâm lấn xuyên lớp cơ riêng tới mô dưới thanh mạc / quanh đại trực tràng' },
            { code: 'T4a', desc: 'U xâm lấn xuyên qua phúc mạc tạng (bao gồm thủng thanh mạc)' },
            { code: 'T4b', desc: 'U xâm lấn trực tiếp hoặc dính chặt vào cơ quan / cấu trúc lân cận' },
            { code: 'Tx', desc: 'Khối u nguyên phát không thể đánh giá (ghi rõ lý do)' }
        ],
        N: [
            { code: 'N0', desc: 'Không ghi nhận di căn hạch vùng trên hình ảnh học' },
            { code: 'N1', desc: 'Di căn 1–3 hạch vùng hoặc có nhân vệ tinh (tumor deposit N1c)' },
            { code: 'N2', desc: 'Di căn từ 4 hạch vùng trở lên (N2a: 4–6 hạch; N2b: ≥ 7 hạch)' },
            { code: 'Nx', desc: 'Hạch vùng không thể đánh giá (ghi rõ lý do)' }
        ],
        M: [
            { code: 'M0', desc: 'Không ghi nhận di căn xa' },
            { code: 'M1a', desc: 'Di căn xa khu trú 01 cơ quan / vị trí, không di căn phúc mạc' },
            { code: 'M1b', desc: 'Di căn xa ≥ 02 cơ quan / vị trí, không di căn phúc mạc' },
            { code: 'M1c', desc: 'Di căn phúc mạc (đơn độc hoặc kèm tạng khác)' },
            { code: 'Mx', desc: 'Chưa đánh giá đủ di căn xa (ghi rõ lý do)' }
        ]
    },
    AJCC_V9_2023_ANUS: {
        editionTitle: 'AJCC Version 9 (2023 — Ống hậu môn SCC)',
        T: [
            { code: 'Tis', desc: 'Tổn thương nội biểu mô gai độ cao (HSIL / Bowen / AIN II–III)' },
            { code: 'T1', desc: 'U đường kính lớn nhất ≤ 2 cm' },
            { code: 'T2', desc: 'U đường kính > 2 cm nhưng ≤ 5 cm' },
            { code: 'T3', desc: 'U đường kính lớn nhất > 5 cm' },
            { code: 'T4', desc: 'U bất kể kích thước xâm lấn cơ quan lân cận (âm đạo, niệu đạo, bàng quang)' },
            { code: 'Tx', desc: 'Khối u nguyên phát không thể đánh giá (ghi rõ lý do)' }
        ],
        N: [
            { code: 'N0', desc: 'Không di căn hạch vùng' },
            { code: 'N1', desc: 'Di căn hạch bẹn, mạc treo trực tràng, chậu trong hoặc chậu ngoài' },
            { code: 'Nx', desc: 'Hạch vùng không thể đánh giá (ghi rõ lý do)' }
        ],
        M: [
            { code: 'M0', desc: 'Không di căn xa' },
            { code: 'M1', desc: 'Có di căn xa' },
            { code: 'Mx', desc: 'Chưa đánh giá đủ di căn xa (ghi rõ lý do)' }
        ]
    }
};

// SSoT từ điển Việt hóa 100% các mã ngữ cảnh lâm sàng (B1..B4), kênh hội chẩn cấp cứu & nhật ký duyệt (BUG-204)
const SAP_CONTEXT_ENUM_LABELS = {
    // Module B1: Lành tính hậu môn – trực tràng
    not_fistula: 'Không phải rò hậu môn (Trĩ / Nứt kẽ / Áp-xe)',
    simple_fistula: 'Rò hậu môn đơn giản',
    complex_or_recurrent_fistula: 'Rò hậu môn phức tạp / tái phát',
    mri_fistula_done: 'Đã chụp MRI đường rò',
    pelvic_mri_done: 'Đã chụp MRI đường rò',
    endoanal_us_done: 'Đã siêu âm lòng trực tràng – hậu môn',
    not_indicated_simple: 'Không chỉ định MRI (rò thấp/đơn giản)',
    pending_or_contraindicated: 'Chưa chụp / Chống chỉ định MRI',
    other_note: 'Hình ảnh học khác',
    // Module B2: Lành tính đại trực tràng – ổ bụng / Đóng HMNT
    stoma_management: 'Quản lý / Đóng hậu môn nhân tạo',
    stoma_closure: 'Đóng hậu môn nhân tạo',
    stoma_closure_reversal: 'Đóng hậu môn nhân tạo / Lập lại lưu thông',
    diverticular_or_ibd: 'Túi thừa / Viêm ruột (IBD)',
    diverticular_ibd_volvulus: 'Túi thừa / Viêm ruột / Xoắn đại tràng',
    diverticulitis_appendicitis: 'Viêm túi thừa / Viêm ruột thừa',
    rectal_prolapse: 'Sa trực tràng',
    rectal_prolapse_pelvic_floor: 'Sa trực tràng / Sàn chậu',
    benign_stricture_fistula: 'Hẹp / Rò đại trực tràng lành tính',
    other_benign_abdominal: 'Lành tính đại trực tràng – ổ bụng khác',
    benign_polyposis_other: 'Polyp lành tính lớn / Bệnh lý lành tính khác',
    full_mechanical_prep: 'Chuẩn bị đại tràng cơ học đầy đủ',
    oral_mechanical_prep: 'Chuẩn bị đại tràng cơ học đường uống',
    mechanical_oral_abx: 'Chuẩn bị đại tràng cơ học + Kháng sinh uống',
    enema_only: 'Thụt tháo tại chỗ',
    eras_no_prep: 'ERAS không chuẩn bị ruột cơ học',
    no_prep_eras: 'ERAS không chuẩn bị ruột cơ học',
    eras_no_mechanical: 'ERAS không chuẩn bị ruột cơ học',
    endoscopy_or_contrast_patent: 'Nội soi / X-quang cản quang thông tốt',
    confirmed_patent: 'Đã chụp/soi kiểm tra thông suốt đầu dưới',
    stricture_planned_resection: 'Có hẹp miệng nối — dự kiến cắt nối lại',
    // Module B3: Ung thư đại trực tràng – ống hậu môn
    right_colon: 'Đại tràng phải',
    cecum_right_colon: 'Đại tràng phải',
    transverse_colon: 'Đại tràng ngang',
    left_colon: 'Đại tràng trái',
    sigmoid: 'Đại tràng chậu hông (Sigma)',
    sigmoid_colon: 'Đại tràng chậu hông (Sigma)',
    rectum_upper: 'Trực tràng cao',
    rectum_high: 'Trực tràng cao',
    rectum_mid: 'Trực tràng giữa',
    rectum_low: 'Trực tràng thấp',
    anal_canal: 'Ống hậu môn',
    adenocarcinoma: 'Carcinôm tuyến (Adenocarcinoma)',
    adenocarcinoma_well_mod: 'Carcinôm tuyến biệt hóa tốt/vừa',
    mucinous_signet: 'Carcinôm nhầy / tế bào nhẫn',
    adenocarcinoma_poor_mucinous_signet: 'Carcinôm tuyến kém / nhầy / tế bào nhẫn',
    scc: 'Carcinôm tế bào gai (SCC)',
    neuroendocrine_gist_other: 'Thần kinh nội tiết / GIST / Khác',
    upfront_surgery: 'Mổ kỳ đầu',
    post_neoadjuvant_crt: 'Sau hóa xạ trị tiền phẫu (CRT)',
    post_long_course_crt: 'Sau hóa xạ trị tiền phẫu dài ngày (CRT)',
    post_tnt: 'Sau điều trị tân bổ trợ toàn diện (TNT)',
    post_systemic_chemo: 'Sau hóa trị toàn thân',
    mdt_completed: 'Đã hội chẩn Ung bướu / MDT',
    standard_guideline_no_mdt_needed: 'Phác đồ chuẩn thường quy (không cần MDT)',
    not_required_standard: 'Phác đồ chuẩn thường quy (không cần MDT)',
    mdt_pending: 'Đang chờ kết luận MDT',
    department_board_reviewed: 'Đã thông qua giao ban chuyên môn khoa',
    crm_clear: 'CRM âm tính (> 1mm)',
    crm_threatened_or_positive: 'CRM bị đe dọa / dương tính (≤ 1mm)',
    unknown_no_pelvic_mri: 'Chưa có MRI tiểu khung',
    emvi_negative: 'EMVI âm tính (không xâm lấn mạch máu ngoài thành)',
    emvi_positive: 'EMVI dương tính (có xâm lấn mạch máu ngoài thành)',
    not_assessed: 'Chưa đánh giá EMVI',
    not_applicable: 'Không áp dụng',
    // Module B4: U tân sinh đặc thù / nghi ác chưa GPB
    gist_or_submucosal: 'GIST / U dưới niêm mạc',
    gist_submucosal: 'GIST / U dưới niêm mạc',
    gist_net: 'U mô đệm (GIST) / Thần kinh nội tiết (NET)',
    net: 'U thần kinh nội tiết (NET)',
    giant_polyp_dysplasia: 'Polyp lớn loạn sản cao',
    large_villous_polyp: 'Polyp u tuyến lớn nguy cơ hóa ác',
    presacral_retroperitoneal_tumor: 'U trước xương cùng / sau phúc mạc',
    presacral_retroperitoneal_pelvic: 'U trước xương cùng / sau phúc mạc vùng chậu',
    recurrent_pelvic_tumor: 'U tiểu khung / sau phúc mạc tái phát',
    suspected_malignancy_biopsy_negative: 'U nghi ác sinh thiết âm tính / hẹp',
    biopsy_confirmed_special: 'Đã có GPB / Hóa mô miễn dịch',
    positive_specific: 'Đã có GPB / Hóa mô miễn dịch xác định',
    submucosal_not_biopsied: 'U dưới niêm / trước xương cùng không sinh thiết',
    stenotic_or_bleeding_failed_biopsy: 'Hẹp khít / chảy máu sinh thiết chưa ra u',
    negative_inconclusive_with_reason: 'Sinh thiết âm tính / Không sinh thiết trước mổ',
    localized_resectable: 'Khu trú — cắt trọn được R0',
    adjacent_organ_involvement: 'Xâm lấn tạng lân cận — phối hợp đa tạng',
    pelvic_mri_eus_done: 'Đã đánh giá MRI tiểu khung & Siêu âm nội soi (EUS)',
    ct_mri_multiphase_done: 'Đã chụp CT / MRI đa thì đánh giá xâm lấn'
};

const SAP_EMERGENCY_CHANNEL_LABELS = {
    phone: 'Điện thoại trực tiếp',
    in_person: 'Báo cáo trực tiếp tại viện',
    zalo_duty: 'Tin nhắn trực BCN'
};

const SAP_WAL_ACTION_LABELS = {
    save_draft: 'Lưu cập nhật hồ sơ chuẩn bị',
    bulk_confirm_routine: 'Xác nhận nhanh các mục thường quy',
    undo_bulk_confirm: 'Hoàn tác xác nhận nhanh',
    change_pathology_group: 'Điều chỉnh nhóm bệnh lý chuyên khoa',
    request_attending_verify: 'Học viên gửi mời BS chính xác nhận',
    submit_routine: 'BS chính trình duyệt mổ tại khoa',
    submit_emergency_exception: 'Ghi nhận cổng Ngoại lệ Cấp cứu',
    preapprove_deputy: 'Phó Trưởng khoa Tiền duyệt hồ sơ',
    return_for_revision: 'BCN trả hồ sơ yêu cầu bổ sung',
    approve_routine: 'BCN phê duyệt mổ tại khoa',
    approve_initial: 'BCN phê duyệt mổ lần đầu',
    approve_reapproval: 'BCN phê duyệt lại sau điều chỉnh',
    verify_custom_procedure_class: 'BCN xác minh hạng kỹ thuật ngoài DM 309',
    approve_emergency_exception: 'BCN xác nhận Ngoại lệ Cấp cứu',
    hold_post_approval: 'Đặt Tạm hoãn tại khoa sau duyệt',
    release_post_approval_hold: 'Gỡ Tạm hoãn & khôi phục duyệt khoa',
    revoke_approval: 'BCN thu hồi phê duyệt tại khoa',
    create_delegation: 'Cấp ủy quyền phê duyệt mổ BCN',
    revoke_delegation: 'Thu hồi ủy quyền phê duyệt mổ BCN',
    update_approval_config: 'Cập nhật cấu hình Duyệt mổ tại khoa',
    move_to_trash: 'Chuyển ca mổ vào thùng rác',
    restore_from_trash: 'Khôi phục ca mổ từ thùng rác',
    purge_from_trash: 'Xóa vĩnh viễn ca mổ khỏi thùng rác',
    sandbox_seed_samples: 'Khởi tạo bộ 16 ca mẫu [TEST]',
    sandbox_reseed_samples: 'Làm mới bộ 16 ca mẫu [TEST]',
    sandbox_cleanup_samples: 'Dọn dẹp toàn bộ ca mẫu [TEST]',
    sandbox_create_from_schedule: 'Tạo ca giả lập [TEST] từ Lịch mổ tuần',
    disaster_restore_reconciled: 'Đồng bộ khôi phục dữ liệu dự phòng',
    tier_a_schedule_edit: 'Cập nhật thông tin lịch mổ',
    tier_a_schedule_edit_invalidated_approval: 'Sửa lịch mổ sau duyệt — chuyển Chờ duyệt lại',
    tier_a_schedule_edit_requires_resubmit: 'Sửa lịch mổ sau trình — cần trình lại',
    tier_a_draft_edit_invalidated_approval: 'Sửa hồ sơ trọng yếu sau duyệt — chuyển Chờ duyệt lại',
    tier_a_draft_edit_requires_resubmit: 'Sửa hồ sơ trọng yếu sau trình — cần trình lại',
    schedule_switch_to_nsth: 'Chuyển sang thẩm quyền Khoa NSTH',
    schedule_switch_from_nsth_to_surgical: 'Chuyển từ NSTH sang luồng duyệt Khoa PTĐTT',
    robot_case_created: 'Tạo hồ sơ Điều phối Robot mới',
    robot_consult_updated: 'Cập nhật kết quả tư vấn phẫu thuật Robot',
    robot_step1_scheduled: 'Điều phối B1: Xếp lịch phẫu thuật Robot',
    robot_step2_preop: 'Điều phối B2: Xác nhận hoàn tất tiền phẫu Robot',
    robot_step3_inpatient: 'Điều phối B3: Xác nhận nhập viện & đồng bộ Lịch mổ tuần',
    robot_case_info_updated: 'Cập nhật thông tin hồ sơ Điều phối Robot',
    robot_schedule_updated: 'Điều chỉnh ngày/ca/PTV lịch mổ Robot',
    robot_note_updated: 'Cập nhật ghi chú nhanh Điều phối Robot',
    robot_discharged_wait: 'Chuyển bệnh nhân Robot sang Xuất viện chờ',
    robot_readmitted: 'Tiếp nhận nhập viện lại & xếp lịch Robot mới',
    robot_postponed: 'Hoãn ca phẫu thuật Robot & giải phóng slot',
    robot_restored_to_schedule: 'Xếp lịch lại cho ca Robot hoãn / xuất viện chờ',
    robot_soft_deleted: 'Đưa hồ sơ Robot vào Thùng rác (tạm ẩn khỏi lịch)',
    robot_restored_trash: 'Khôi phục hồ sơ Robot từ Thùng rác',
    robot_archived_deleted: 'Lưu trữ ẩn hồ sơ Robot từ Thùng rác (Zero-RM)',
    robot_linked_existing_surgery: 'Liên kết ca Robot sẵn có từ Lịch mổ tuần',
    robot_auto_rollover: 'Hệ thống tự động chuyển ca B3 quá ngày sang Đã mổ & lưu trữ thùng rác >14 ngày',
    robot_config_updated: 'Cập nhật cấu hình Điều phối viên Robot & mẫu A5 P.CTXH',
    robot_synced_from_weekly_schedule: 'Đồng bộ hai chiều chỉnh sửa ca Robot từ Lịch mổ tuần'
};

const SurgeryApprovalPage = {
    _subtab: 'cases', // 'cases' | 'delegations' | 'logs'
    _filters: {
        scope: 'all_open', // 'week' | 'all_open'
        podId: 'all',
        status: 'my_work', // BƯỚC 1.1: Default role-based "Việc của tôi"
        search: ''
    },
    _moreFiltersOpen: false,
    _scopeDetailOpen: false,
    _canaryCollapsedMobile: true,
    _mobileCanaryExpanded: false,
    _simulatedStaffId: 0,
    _catalogData: null,
    _catalogLoading: null,
    _logsState: null,
    _openCaseId: null,
    _catalogQuery: '',
    _catalogBrowseOpen: false,
    _catalogApproachFilter: 'all',
    _catalogRankFilter: 'all',
    _activeActionDrawer: null,
    _moreActionsOpen: false,
    _bcnViewMode: 'summary', // 'summary' | 'steps' (BƯỚC 3.2)
    _expandedSteps: { 1: null, 2: null, 3: null },
    _currentFocusStep: 1,
    _highlightFieldId: null,
    _lastGateErrors: null,
    _returnChipDraft: [],
    _holdCatDraft: 'clinical_change',
    _emLeaderDraft: 1,
    _emChannelDraft: 'phone',
    _emOwnerDraft: 0,
    _bulkUndoExpiresAt: 0,
    _bulkUndoTimer: null,
    _approvedSnapCache: {},
    _isDraftDirty: false,
    _pendingDraftPatch: null,
    _contribExpandedMap: {},
    _contribTimelineCache: {},
    _proxyChipDraft: '',
    _verifiedClassDraft: '',
    _verifiedBasisDraft: '',
    _externalPrivConfirmedDraft: false,
    _tnmStageTab: 'cTNM', // 'cTNM' | 'ycTNM'
    _kpiMode: 'bySurgeryDate', // 'bySurgeryDate' | 'byApprovalDate'
    _kpiData: null,
    _kpiOpen: false,

    hasUnsavedDraft() {
        return Boolean(this._openCaseId && this._isDraftDirty);
    },

    async flushPendingDraftBeforeSwitch() {
        if (!this._openCaseId || !this._isDraftDirty) return;
        const sid = this._openCaseId;
        const patch = this._pendingDraftPatch;
        this._isDraftDirty = false;
        this._pendingDraftPatch = null;
        if (patch && Object.keys(patch).length > 0) {
            await this.patchDraft(sid, patch, true);
        }
    },

    discardOpenDraft() {
        this._isDraftDirty = false;
        this._pendingDraftPatch = null;
        if (this._openCaseId && typeof Modal !== 'undefined') {
            Modal.close();
        }
    },

    DiscardDraftOnAccountChange() {
        this._isDraftDirty = false;
        this._pendingDraftPatch = null;
        this._simulatedStaffId = 0;
        if (this._openCaseId && typeof Modal !== 'undefined') {
            Modal.close();
        }
    },

    _ico(emoji, size = 15) {
        const key = String(emoji || '').trim();
        if (!key) return '';
        if (key === '—' || key === '○') {
            return `<span class="sap-ico" aria-hidden="true">${key}</span>`;
        }
        if (key === '☐') {
            return `<span class="sap-ico" aria-hidden="true"><span style="display:inline-block;width:13px;height:13px;border:1.5px solid currentColor;border-radius:3px;"></span></span>`;
        }
        const map = {
            '🛡️': 'shield',
            '🎓': 'book-open',
            '🩺': 'stethoscope',
            '👀': 'eye',
            '🔒': 'lock',
            '📅': 'calendar',
            '🧪': 'flask',
            '🏥': 'building',
            '📋': 'clipboard',
            '🤝': 'handshake',
            '👤': 'user',
            '📊': 'bar-chart',
            '✅': 'check-circle',
            '☑️': 'check-circle',
            '✓': 'check',
            '🌐': 'external-link',
            '🎲': 'sparkles',
            '🧹': 'trash',
            '⚙️': 'sliders',
            '⛔': 'alert-triangle',
            '⚠️': 'alert-triangle',
            '⚡': 'zap',
            '🚨': 'alert-triangle',
            '💊': 'activity',
            '🩹': 'activity',
            '🔄': 'refresh',
            '↩️': 'refresh',
            '📝': 'file-text',
            '🎭': 'sparkles',
            '✨': 'sparkles',
            '⭐': 'sparkles',
            '✍️': 'edit',
            '🔍': 'search',
            '🎗️': 'activity',
            '🧬': 'activity',
            '⏳': 'clock',
            '🕒': 'clock',
            '⏸️': 'clock',
            '⏭️': 'chevron-right',
            '▶️': 'chevron-right',
            '🚀': 'check-circle',
            '🚫': 'x',
            'ⓘ': 'help-circle',
            '🔹': 'chevron-right',
        };
        const svgName = map[key] || key;
        const svg = (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(svgName, size) : '');
        return `<span class="sap-ico" aria-hidden="true">${svg}</span>`;
    },

    _splitLeadingEmoji(label) {
        const str = String(label || '').trim();
        const m = str.match(/^([^\w\sÀ-ỹ]+)\s+(.*)$/u);
        if (m) return { icon: m[1], text: m[2] };
        return { icon: '', text: str };
    },

    // ── Canary Gate: Visible to Superadmin always, or all staff when rolloutAccessMode === 'all_staff' ──
    getConfig() {
        const cfg = Store._data?.surgeryApprovalConfig;
        if (cfg && typeof cfg === 'object') {
            return {
                ...cfg,
                sandboxOnlyMode: typeof cfg.sandboxOnlyMode === 'boolean'
                    ? cfg.sandboxOnlyMode
                    : (cfg.rolloutAccessMode !== 'all_staff')
            };
        }
        return {
            scope: 'departmental_step1_only',
            zeroHisCoupling: true,
            rolloutAccessMode: 'superadmin_only',
            sandboxOnlyMode: true,
            checklistMode: 'enforced_gate',
            rolloutEffectiveSurgeryDate: '2026-11-02',
            nsthInternalPrecheckEnabled: false,
            scopeLegendText: 'Chú giải (Duyệt nội bộ Khoa = Bước 01–04 toàn viện, độc lập HIS): ✅ Đã duyệt · ⏳ Chờ duyệt · 📝 Chưa trình · ↩️ Trả về · ⏸️ Tạm hoãn · ⚡ Ngoại lệ'
        };
    },

    isFeatureVisibleForCurrentUser() {
        const session = (typeof Auth !== 'undefined' && Auth.getSession) ? Auth.getSession() : null;
        if (!session) return false;
        if (typeof App !== 'undefined' && App.isSuperAdmin && App.isSuperAdmin()) return true;
        return this.getConfig().rolloutAccessMode === 'all_staff';
    },

    canAccessSandboxCases() {
        if (!this.isFeatureVisibleForCurrentUser()) return false;
        if (typeof App !== 'undefined' && App.isSuperAdmin && App.isSuperAdmin()) return true;
        const cfg = this.getConfig();
        return cfg.rolloutAccessMode === 'all_staff' && cfg.sandboxOnlyMode !== false;
    },

    isInPhase1Scope(surgery) {
        if (!surgery || typeof surgery !== 'object') return false;
        if (surgery.approachType === 'nsth') return false;
        const appStatus = surgery.approval?.status || '';
        if (appStatus === 'not_in_scope' || appStatus === 'legacy_exempt' || appStatus === 'trashed_inactive') return false;
        const stype = surgery.surgeryType || 'chuongtrinh';
        if (!['chuongtrinh', 'robot'].includes(stype)) return false;
        const dStr = String(surgery.date || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return false;
        if (surgery.isTestSandboxCase !== true) {
            const effDate = this.getConfig().rolloutEffectiveSurgeryDate || '2026-11-09';
            if (dStr < effDate && !appStatus) return false;
        }
        return true;
    },

    isCaseApprovalEnabled(surgery) {
        if (!this.isFeatureVisibleForCurrentUser()) return false;
        if (!surgery || typeof surgery !== 'object') return false;
        if (!this.isInPhase1Scope(surgery)) return false;
        if (this.getConfig().sandboxOnlyMode !== false) {
            return surgery.isTestSandboxCase === true && this.canAccessSandboxCases();
        }
        if (surgery.isTestSandboxCase === true) {
            return Boolean(typeof App !== 'undefined' && App.isSuperAdmin && App.isSuperAdmin());
        }
        return true;
    },

    // ── Exact 6-Condition Green Tick Predicate & 12-Row Departmental Truth Table (UNCHANGED LOGIC) ──
    isApprovalGreenTickValid(surgery) {
        if (!surgery || typeof surgery !== 'object') return false;
        if (!['mo', 'noisoi', 'robot'].includes(surgery.approachType)) return false;
        const caseRev = surgery.caseRevision;
        if (!Number.isInteger(caseRev) || caseRev < 1) return false;
        const app = surgery.approval;
        if (!app || typeof app !== 'object') return false;
        if (app.status !== 'approved') return false;
        if (app.activeHold !== null && app.activeHold !== undefined) return false;
        const snap = app.approvedSnapshot;
        if (!snap || typeof snap !== 'object') return false;
        if (!Number.isInteger(snap.caseRevision) || snap.caseRevision !== caseRev) return false;
        return true;
    },

    getApprovalBadgeMeta(surgery) {
        if (!surgery || typeof surgery !== 'object') {
            return { row: 10, badgeCode: 'SYNC_ERROR', badgeLabel: '⚠️ Lỗi đồng bộ phiên bản duyệt', isGreenTickValid: false, cssClass: 'sap-badge--error' };
        }
        const approach = surgery.approachType;
        const app = (surgery.approval && typeof surgery.approval === 'object') ? surgery.approval : {};
        const status = app.status;
        const activeHold = app.activeHold;

        if (status === 'trashed_inactive') {
            return { row: 12, badgeCode: 'TRASHED_INACTIVE', badgeLabel: '', isGreenTickValid: false, cssClass: '' };
        }
        if (approach === 'nsth' || status === 'nsth_external_authority') {
            return { row: 12, badgeCode: 'NSTH_EXTERNAL', badgeLabel: '🔹 Thẩm quyền Khoa NSTH', isGreenTickValid: false, cssClass: 'sap-badge--nsth' };
        }
        if (status === 'legacy_exempt' || status === 'not_in_scope' || !['chuongtrinh', 'robot'].includes(surgery.surgeryType || 'chuongtrinh')) {
            return { row: 11, badgeCode: 'NOT_IN_SCOPE', badgeLabel: '', isGreenTickValid: false, cssClass: '' };
        }
        if (status === 'legacy_unverified_manual_review') {
            return { row: 11, badgeCode: 'LEGACY_MANUAL_REVIEW', badgeLabel: '⚠️ Cần rà soát dữ liệu lịch sử', isGreenTickValid: false, cssClass: 'sap-badge--legacy' };
        }
        if (status === 'post_approval_hold' || (activeHold !== null && activeHold !== undefined)) {
            return { row: 2, badgeCode: 'DEPT_POST_APPROVAL_HOLD', badgeLabel: '⏸️ Tạm hoãn tại khoa', isGreenTickValid: false, cssClass: 'sap-badge--hold' };
        }
        if (this.isApprovalGreenTickValid(surgery)) {
            return { row: 1, badgeCode: 'DEPT_APPROVED_STANDARD', badgeLabel: '✅ Đã duyệt tại khoa', isGreenTickValid: true, cssClass: 'sap-badge--approved' };
        }
        if (status === 'approved') {
            return { row: 10, badgeCode: 'SYNC_VERSION_CORRUPT', badgeLabel: '⚠️ Lỗi đồng bộ phiên bản duyệt', isGreenTickValid: false, cssClass: 'sap-badge--error' };
        }
        if (status === 'approved_with_exception') {
            return { row: 3, badgeCode: 'DEPT_APPROVED_EMERGENCY_EXCEPTION', badgeLabel: '⚡ Duyệt ngoại lệ cấp cứu (Khoa)', isGreenTickValid: false, cssClass: 'sap-badge--emergency' };
        }
        if (status === 'reapproval_required') {
            return { row: 4, badgeCode: 'DEPT_REAPPROVAL_REQUIRED', badgeLabel: '🔄 Chờ duyệt lại thay đổi', isGreenTickValid: false, cssClass: 'sap-badge--reapproval' };
        }
        if (status === 'returned_for_revision') {
            return { row: 5, badgeCode: 'DEPT_RETURNED_FOR_REVISION', badgeLabel: '↩️ BCN yêu cầu bổ sung', isGreenTickValid: false, cssClass: 'sap-badge--returned' };
        }
        if (status === 'revoked_by_bcn') {
            return { row: 6, badgeCode: 'DEPT_REVOKED_BY_BCN', badgeLabel: '🚫 Đã thu hồi duyệt khoa', isGreenTickValid: false, cssClass: 'sap-badge--revoked' };
        }
        if (status === 'preapproved') {
            return { row: 7, badgeCode: 'DEPT_PREAPPROVED', badgeLabel: '☑️ Đạt tiền duyệt — Chờ Trưởng khoa', isGreenTickValid: false, cssClass: 'sap-badge--preapproved' };
        }
        if (status === 'submitted' || status === 'emergency_exception_pending_ack') {
            return { row: 8, badgeCode: 'DEPT_SUBMITTED_PENDING_BCN', badgeLabel: '⏳ Chờ BCN duyệt khoa', isGreenTickValid: false, cssClass: 'sap-badge--submitted' };
        }
        if (status === 'ready_for_attending') {
            return { row: 9, badgeCode: 'DEPT_DRAFT_UNSUBMITTED', badgeLabel: '🩺 Chờ BS chính xác nhận', isGreenTickValid: false, cssClass: 'sap-badge--draft' };
        }
        return { row: 9, badgeCode: 'DEPT_DRAFT_UNSUBMITTED', badgeLabel: '📝 Chưa trình duyệt khoa', isGreenTickValid: false, cssClass: 'sap-badge--draft' };
    },

    // BƯỚC 4.1: Gom 12 trạng thái kỹ thuật về đúng 6 nhãn ngắn trên Lịch mổ tuần & PNG
    getScheduleShortBadgeMeta(surgery) {
        if (!surgery || typeof surgery !== 'object') return null;
        const full = this.getApprovalBadgeMeta(surgery);
        if (!full.badgeLabel || surgery.approachType === 'nsth') return null;
        const status = surgery.approval?.status || 'draft_unsubmitted';
        const activeHold = surgery.approval?.activeHold;

        if (status === 'post_approval_hold' || (activeHold !== null && activeHold !== undefined)) {
            return { icon: '⏸️', shortLabel: 'Tạm hoãn', fullLabel: full.badgeLabel, cssClass: 'sap-badge--hold', isGreenTickValid: false, badgeCode: full.badgeCode };
        }
        if (this.isApprovalGreenTickValid(surgery)) {
            return { icon: '✅', shortLabel: 'Đã duyệt', fullLabel: full.badgeLabel, cssClass: 'sap-badge--approved', isGreenTickValid: true, badgeCode: full.badgeCode };
        }
        if (status === 'approved_with_exception' || status === 'emergency_exception_pending_ack') {
            return { icon: '⚡', shortLabel: 'Ngoại lệ', fullLabel: full.badgeLabel, cssClass: 'sap-badge--emergency', isGreenTickValid: false, badgeCode: full.badgeCode };
        }
        if (status === 'returned_for_revision' || status === 'revoked_by_bcn' || status === 'approved') {
            return { icon: '↩️', shortLabel: 'Trả về', fullLabel: full.badgeLabel, cssClass: 'sap-badge--returned', isGreenTickValid: false, badgeCode: full.badgeCode };
        }
        if (status === 'submitted' || status === 'preapproved' || status === 'reapproval_required') {
            return { icon: '⏳', shortLabel: 'Chờ duyệt', fullLabel: full.badgeLabel, cssClass: 'sap-badge--submitted', isGreenTickValid: false, badgeCode: full.badgeCode };
        }
        return { icon: '📝', shortLabel: 'Chưa trình', fullLabel: full.badgeLabel, cssClass: 'sap-badge--draft', isGreenTickValid: false, badgeCode: full.badgeCode };
    },

    renderBadge(surgery, compact = false) {
        const meta = this.getApprovalBadgeMeta(surgery);
        if (!meta.badgeLabel) return '';
        const parts = this._splitLeadingEmoji(meta.badgeLabel);
        return `<span class="sap-badge ${meta.cssClass} ${compact ? 'sap-badge--compact' : ''}" data-badge-code="${meta.badgeCode}" title="${Utils.escapeHtml(meta.badgeLabel)}">${parts.icon ? this._ico(parts.icon) + ' ' : ''}<span>${Utils.escapeHtml(parts.text)}</span></span>`;
    },

    // BƯỚC 4.1 & 4.2: Nhãn ngắn trên thẻ Lịch mổ tuần — bấm mở thẳng hồ sơ duyệt của ca
    renderScheduleBadge(surgery) {
        const meta = this.getScheduleShortBadgeMeta(surgery);
        if (!meta) return '';
        const tooltip = `${meta.fullLabel} (Duyệt nội bộ Khoa = Bước 01–04 toàn viện, trước Bước 05 Tiền mê GMHS 1) — Bấm mở hồ sơ duyệt`;
        return `<button type="button" class="sap-badge sap-sched-badge ${meta.cssClass}" data-badge-code="${meta.badgeCode}" title="${Utils.escapeHtml(tooltip)}" aria-label="${Utils.escapeHtml(meta.shortLabel + ' — ' + (surgery.patientName || ''))}" onclick="event.stopPropagation();SurgeryApprovalPage.openCaseModal(${surgery.id}, { source: 'schedule' })">${this._ico(meta.icon)}<span>${Utils.escapeHtml(meta.shortLabel)}</span></button>`;
    },

    getEffectiveActor(surgery = null) {
        const session = Auth.getSession() || {};
        const simId = Number(this._simulatedStaffId || 0);
        const canSimulate = App.isSuperAdmin() && simId > 0 && (!surgery || surgery.isTestSandboxCase === true);
        if (canSimulate) {
            const st = Store.getById('staff', simId);
            return {
                staffId: simId,
                name: st ? st.name : `Nhân sự #${simId}`,
                title: st ? (st.title || '') : '',
                role: st ? (st.role || '') : '',
                isAdmin: SAP_BCN_IDS.has(simId) || simId === 3,
                isSuperAdmin: false,
                isSimulated: true
            };
        }
        return {
            staffId: Number(session.staffId || 0),
            name: session.name || session.username || '',
            title: session.title || '',
            role: session.role || '',
            isAdmin: Boolean(session.isAdmin || session.isSuperAdmin),
            isSuperAdmin: Boolean(session.isSuperAdmin),
            isSimulated: false
        };
    },

    _isTraineeActor(actor) {
        const sid = Number(actor?.staffId || 0);
        const role = String(actor?.role || '').toLowerCase();
        return SAP_TRAINEE_IDS.has(sid) || role.includes('học viên') || role.includes('nội trú');
    },

    _isAttendingActor(actor) {
        const sid = Number(actor?.staffId || 0);
        if (SAP_ATTENDING_IDS.has(sid)) return true;
        const role = String(actor?.role || '');
        return (role.includes('Bác sĩ chính') || role.includes('Trưởng khoa') || role.includes('Phó trưởng khoa'))
            && !this._isTraineeActor(actor);
    },

    _canActorEditCases(actor) {
        const sid = Number(actor?.staffId || 0);
        return this._isTraineeActor(actor) || this._isAttendingActor(actor) || SAP_BCN_IDS.has(sid);
    },

    _isSamePodAttending(s, staffId) {
        const sid = Number(staffId || 0);
        if (!sid || !s) return false;
        const rooms = this._catalogData?.podRoster?.rooms || {};
        const wardRoom = s.podAssignment?.wardRoom || '';
        const rmInfo = rooms[wardRoom];
        if (rmInfo && Array.isArray(rmInfo.attendingStaffIds) && rmInfo.attendingStaffIds.map(Number).includes(sid)) {
            return true;
        }
        const mainId = Number(s.mainSurgeon || 0);
        if (!wardRoom || wardRoom === 'unassigned') {
            const mainPods = new Set(
                Object.values(rooms)
                    .filter(r => Array.isArray(r.attendingStaffIds) && r.attendingStaffIds.map(Number).includes(mainId))
                    .map(r => Number(r.podId))
            );
            return Object.values(rooms).some(
                r => mainPods.has(Number(r.podId)) && Array.isArray(r.attendingStaffIds) && r.attendingStaffIds.map(Number).includes(sid)
            );
        }
        return false;
    },

    _canActorSubmitCase(s, actor) {
        if (!s || !actor) return false;
        const sid = Number(actor.staffId || 0);
        if (SAP_BCN_IDS.has(sid)) return true;
        if (!this._isAttendingActor(actor)) return false;
        if (sid === Number(s.mainSurgeon || 0) || sid === Number(s.coordinatingAttendingStaffId || 0)) return true;
        if (sid === Number(s.assistSurgeon1 || 0)) return true;
        return this._isSamePodAttending(s, sid);
    },

    _canActorHoldCase(s, actor) {
        if (!s || !actor) return false;
        const sid = Number(actor.staffId || 0);
        if (SAP_BCN_IDS.has(sid)) return true;
        if (!this._isAttendingActor(actor)) return false;
        if (sid === Number(s.mainSurgeon || 0) || sid === Number(s.coordinatingAttendingStaffId || 0)) return true;
        return this._isSamePodAttending(s, sid);
    },

    _renderOwnRolePermissionSummary(actor) {
        const sid = Number(actor?.staffId || 0);
        const fullName = actor?.title ? `${actor.title} ${actor.name}` : (actor?.name || '');
        if (sid === SAP_CHIEF_ID) {
            return `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-default);font-size:13px;color:var(--text-secondary);">
                <strong>${this._ico('🛡️')} Quyền tài khoản của bạn (${Utils.escapeHtml(fullName)} — Trưởng khoa):</strong>
                Được chuẩn bị/trình ca của mình, lập Ủy quyền BCN cho Phó TK, xem Nhật ký duyệt và Phê duyệt chính thức tại khoa. <em>(Tài khoản cá nhân chỉ kiểm thử đúng quyền thực tế của mình, không giả lập nhân sự khác).</em>
            </div>`;
        }
        if (this._isTraineeActor(actor)) {
            return `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-default);font-size:13px;color:var(--text-secondary);">
                <strong>${this._ico('🎓')} Quyền tài khoản của bạn (${Utils.escapeHtml(fullName)} — Bác sĩ học viên / BSNT):</strong>
                ✅ Được tạo ca [TEST], nhập nháp Bước ①–②, đánh dấu rà sơ bộ Bước ③ và bấm <em>Gửi BS chính xác nhận</em> · 🔒 Bị khóa (403): Không xác nhận Phim gốc (CK-04) / Cam kết PT (CK-08), không bấm Trình duyệt hoặc Phê duyệt BCN, không giả lập tài khoản khác.
            </div>`;
        }
        if (this._isAttendingActor(actor)) {
            return `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-default);font-size:13px;color:var(--text-secondary);">
                <strong>${this._ico('🩺')} Quyền tài khoản của bạn (${Utils.escapeHtml(fullName)} — Bác sĩ chính):</strong>
                ✅ Được tạo ca [TEST] đứng tên mình, xác nhận Bước ①–②–③ (gồm CK-04 & CK-08 trên ca mình phụ trách) và bấm <em>Trình duyệt mổ</em> (hoặc trình thay khi đứng Phụ mổ 1 / cùng khu vực POD) · 🔒 Bị khóa (403): Không Tiền duyệt / Phê duyệt BCN, không trình ca của BS khu vực khác, không giả lập tài khoản khác.
            </div>`;
        }
        return `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-default);font-size:13px;color:var(--text-secondary);">
            <strong>${this._ico('👀')} Quyền tài khoản của bạn (${Utils.escapeHtml(fullName)} — Chế độ Chỉ xem):</strong>
            ✅ Xem danh sách ca mổ, trạng thái duyệt khoa, dự trù máu/vật tư/HMNT và bảng kiểm tiền phẫu · 🔒 Bị khóa (403): Không tạo/chỉnh sửa hồ sơ bác sĩ, không trình duyệt hoặc phê duyệt, không giả lập tài khoản khác.
        </div>`;
    },

    _hasActiveDelegationForDeputy() {
        const dels = Store._data?.approvalDelegations || [];
        const nowMs = Date.now();
        return dels.some(d => !d.revokedAt && nowMs >= new Date(d.effectiveFrom).getTime() && nowMs <= new Date(d.effectiveTo).getTime());
    },

    // Snapshot caching for Step 3.3 ("Chờ duyệt lại": Cũ -> Mới diff)
    _captureApprovedSnapshotIfAny(s) {
        if (!s || !s.id) return;
        if (this.isApprovalGreenTickValid(s) || s.approval?.status === 'approved') {
            const snap = {
                capturedAtRevision: s.caseRevision,
                date: s.date || '',
                method: s.method || '',
                diagnosis: s.diagnosis || '',
                mainSurgeon: Number(s.mainSurgeon || 0),
                urgencyLevel: s.clinicalClassification?.urgencyLevel || 'elective',
                pathologyGroup: s.clinicalClassification?.pathologyGroup?.confirmedValue || '',
                catalogEntryId: s.clinicalClassification?.procedureClass?.confirmedCatalogEntryId || '',
                comorbiditiesSummary: this._formatComorbiditiesSummary(s.clinicalChips?.comorbidities),
                surgicalHistorySummary: this._formatSurgicalHistorySummary(s.clinicalChips?.surgicalHistory),
                allergyHistorySummary: this._formatAllergyHistorySummary(s.clinicalChips?.allergyHistory),
                socialHabitsSummary: this._formatSocialHabitsSummary(s.clinicalChips?.socialHabits),
                antithromboticSummary: this._formatAntithromboticSummary(s.clinicalChips?.antithromboticPlan),
                stomaPlan: s.clinicalChips?.stomaPlan?.value || '',
                crmStatus: s.clinicalChips?.contextChips?.cancerContext?.crmStatus || ''
            };
            this._approvedSnapCache[s.id] = snap;
            if (s.isTestSandboxCase) {
                try {
                    const raw = sessionStorage.getItem('ptdtt_sap_snap_v1');
                    const map = raw ? JSON.parse(raw) : {};
                    map[String(s.id)] = snap;
                    sessionStorage.setItem('ptdtt_sap_snap_v1', JSON.stringify(map));
                } catch (_) {}
            }
        }
    },

    _getCachedApprovedSnapshot(sid) {
        if (this._approvedSnapCache[sid]) return this._approvedSnapCache[sid];
        try {
            const raw = sessionStorage.getItem('ptdtt_sap_snap_v1');
            const map = raw ? JSON.parse(raw) : {};
            if (map[String(sid)]) return map[String(sid)];
        } catch (_) {}
        return null;
    },

    _comorbidityLabel(val) {
        const hit = SAP_COMORBIDITIES.find(c => c.value === val);
        if (hit) return hit.label;
        if (SAP_COMORBIDITY_LEGACY_LABELS[val]) return SAP_COMORBIDITY_LEGACY_LABELS[val];
        return val || '';
    },

    _hasHighRiskPreopHistory(chips) {
        if (!chips || typeof chips !== 'object') return false;
        const anti = chips.antithromboticPlan || {};
        if (anti.mode === 'unheld_urgent_risk') return true;
        const al = chips.allergyHistory || {};
        if (al.status === 'present' && al.reactionSeverity === 'severe_anaphylaxis') return true;
        const sh = chips.surgicalHistory || {};
        if (sh.status === 'present' && (sh.categories || []).includes('prior_anesthesia_or_transfusion_event')) return true;
        const soc = chips.socialHabits || {};
        if (soc.alcoholUse === 'dependent') return true;
        if (soc.substanceAbuse?.status === 'yes') return true;
        return false;
    },

    _areStep2HistoryChipsRoutineConfirmed(chips) {
        if (!chips || typeof chips !== 'object' || this._hasHighRiskPreopHistory(chips)) return false;
        const comorb = chips.comorbidities || {};
        if (!comorb.confirmed || !(comorb.values || []).length) return false;
        const anti = chips.antithromboticPlan || {};
        if (!anti.confirmed || !anti.mode) return false;
        const sh = chips.surgicalHistory || {};
        if (!sh.confirmed || !['none', 'present'].includes(sh.status)) return false;
        const al = chips.allergyHistory || {};
        if (!al.confirmed || !['none', 'present'].includes(al.status)) return false;
        const soc = chips.socialHabits || {};
        const smk = soc.smoking || {};
        const sub = soc.substanceAbuse || {};
        if (!soc.confirmed
            || !['none', 'occasional', 'dependent'].includes(soc.alcoholUse)
            || !['no', 'current', 'former'].includes(smk.status)
            || !['no', 'yes'].includes(sub.status)) {
            return false;
        }
        return true;
    },

    _formatComorbiditiesSummary(comorb) {
        if (!comorb || !comorb.confirmed || !(comorb.values || []).length) return 'Chưa xác nhận';
        if ((comorb.values || []).includes('none')) return 'Chưa ghi nhận';
        const labels = (comorb.values || []).map(v => {
            if (v === 'other' && String(comorb.otherComorbidityNote || '').trim()) {
                return `Khác (${String(comorb.otherComorbidityNote).trim()})`;
            }
            return this._comorbidityLabel(v);
        });
        const tx = String(comorb.medicalTreatmentNote || '').trim();
        return tx ? `${labels.join(', ')} · ĐT: ${tx}` : labels.join(', ');
    },

    _formatSurgicalHistorySummary(sh) {
        if (!sh || !sh.confirmed || !sh.status) return 'Chưa xác nhận';
        if (sh.status === 'unknown') return 'Chưa khai thác (ngoại lệ cấp cứu)';
        if (sh.status === 'none') return 'Chưa từng mổ / vô cảm';
        const catLabels = (sh.categories || []).map(c => SAP_SURGICAL_CATEGORIES.find(x => x.value === c)?.label || c);
        const scarLabel = sh.abdominalScarType && sh.abdominalScarType !== 'not_applicable'
            ? (SAP_ABDOMINAL_SCAR_TYPES.find(x => x.value === sh.abdominalScarType)?.label || '')
            : '';
        const det = String(sh.detailNote || '').trim();
        return [catLabels.join(', '), scarLabel, det].filter(Boolean).join(' · ') || 'Có tiền sử mổ / vô cảm';
    },

    _formatAllergyHistorySummary(al) {
        if (!al || !al.confirmed || !al.status) return 'Chưa xác nhận';
        if (al.status === 'unknown') return 'Chưa khai thác (ngoại lệ cấp cứu)';
        if (al.status === 'none') return 'Chưa ghi nhận';
        const grpLabels = (al.allergenGroups || []).map(g => SAP_ALLERGY_GROUPS.find(x => x.value === g)?.label?.split(' (')[0] || g);
        const sevLabel = SAP_ALLERGY_SEVERITIES.find(x => x.value === al.reactionSeverity)?.label || '';
        const det = String(al.allergenDetail || '').trim();
        return [grpLabels.join(', '), det ? `Tác nhân: ${det}` : '', sevLabel].filter(Boolean).join(' · ') || 'Có tiền sử dị ứng';
    },

    _formatSocialHabitsSummary(soc) {
        if (!soc || !soc.confirmed) return 'Chưa xác nhận';
        const alc = soc.alcoholUse;
        const smk = soc.smoking || {};
        const sub = soc.substanceAbuse || {};
        if (alc === 'unknown' || smk.status === 'unknown' || sub.status === 'unknown') {
            return 'Chưa khai thác (ngoại lệ cấp cứu)';
        }
        const alcLbl = `Rượu bia: ${SAP_ALCOHOL_OPTIONS.find(x => x.value === alc)?.label || '—'}`;
        let smkLbl = `Thuốc lá: ${SAP_SMOKING_OPTIONS.find(x => x.value === smk.status)?.label || '—'}`;
        if (['current', 'former'].includes(smk.status)) {
            if (typeof smk.packYears === 'number' && smk.packYears > 0) {
                smkLbl += ` (${smk.packYears} gói/năm)`;
            } else if (smk.packYearsUnknown) {
                smkLbl += ' (chưa rõ gói/năm)';
            }
        }
        const subNote = String(sub.substanceNote || '').trim();
        const subLbl = sub.status === 'yes'
            ? `Chất gây nghiện: Có${subNote ? ` (${subNote})` : ''}`
            : 'Chất gây nghiện: Không';
        return [alcLbl, smkLbl, subLbl].join(' · ');
    },

    _formatAntithromboticSummary(anti) {
        if (!anti || !anti.confirmed) return 'Chưa xác nhận';
        const modeObj = SAP_ANTITHROMBOTIC_MODES.find(m => m.value === anti.mode);
        const base = modeObj ? modeObj.label : (anti.mode || '');
        if (anti.mode === 'none_confirmed') return base;
        return [base, anti.drugName, anti.lastDoseAt ? `Liều cuối: ${anti.lastDoseAt}` : '', anti.bridgingAgent ? `Bắc cầu: ${anti.bridgingAgent}` : ''].filter(Boolean).join(' · ');
    },

    _newIdemKey(prefix = 'sap') {
        const rnd = (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID()
            : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        return `${prefix}_${rnd}`;
    },

    async _api(path, method = 'GET', body = null, opts = {}) {
        const token = Auth.getToken();
        const epochAtStart = (typeof Auth !== 'undefined' && typeof Auth.getAuthEpoch === 'function')
            ? Auth.getAuthEpoch()
            : 0;
        const headers = {
            'X-Client-Build': String(CLIENT_BUILD)
        };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (body !== null && method !== 'GET') {
            headers['Content-Type'] = 'application/json';
            headers['Idempotency-Key'] = opts.idempotencyKey || this._newIdemKey('mut');
        }
        const simId = Number(opts.simulateStaffId !== undefined ? opts.simulateStaffId : this._simulatedStaffId);
        if (App.isSuperAdmin() && simId > 0 && opts.allowSimulation) {
            headers['X-Simulate-Staff-Id'] = String(simId);
        }

        const ctrl = (typeof Auth !== 'undefined' && typeof Auth.registerInFlightController === 'function')
            ? Auth.registerInFlightController()
            : null;
        let resp;
        try {
            resp = await fetch(path, {
                method,
                headers,
                signal: ctrl ? ctrl.signal : undefined,
                body: (body !== null && method !== 'GET') ? JSON.stringify(body) : undefined
            });
        } finally {
            if (ctrl && typeof Auth !== 'undefined' && typeof Auth.unregisterInFlightController === 'function') {
                Auth.unregisterInFlightController(ctrl);
            }
        }

        if (typeof Auth !== 'undefined' && typeof Auth.getAuthEpoch === 'function' && Auth.getAuthEpoch() !== epochAtStart) {
            const staleErr = new Error('Đã đổi tài khoản trên tab khác — thao tác cũ đã hủy.');
            staleErr.code = 'AUTH_EPOCH_CHANGED';
            throw staleErr;
        }

        let payload = {};
        try {
            payload = await resp.json();
        } catch (_) {
            payload = {};
        }

        if (!resp.ok) {
            if (resp.status === 401 && payload.code === 'SESSION_REVOKED_PASSWORD_CHANGED') {
                if (typeof Auth !== 'undefined') Auth.logout();
                if (typeof App !== 'undefined') App.showLogin();
            }
            if (resp.status === 403 && payload.code === 'PASSWORD_CHANGE_REQUIRED') {
                if (typeof Auth !== 'undefined' && typeof Auth.openMandatoryPasswordChangeModal === 'function') {
                    Auth.openMandatoryPasswordChangeModal();
                }
            }
            if (resp.status === 409 && payload.code === 'CASE_REVISION_MISMATCH' && payload.serverSurgery) {
                this._syncSurgeryInStore(payload.serverSurgery);
                if (this._openCaseId === payload.serverSurgery.id) {
                    this._refreshOpenModal(payload.serverSurgery.id);
                }
            }
            const err = new Error(payload.error || `Không thể thực hiện thao tác (HTTP ${resp.status})`);
            err.status = resp.status;
            err.code = payload.code || payload.errorCode || 'API_ERROR';
            err.payload = payload;
            throw err;
        }
        if (payload && typeof payload === 'object' && typeof Store !== 'undefined') {
            if (payload.version) Store._serverVersion = payload.version;
            if (payload.revisions && typeof payload.revisions === 'object') {
                Store._serverRevisions = Object.assign(Store._serverRevisions || {}, payload.revisions);
            }
            if (method !== 'GET') Store._lastEtag = null;
        }
        return payload;
    },

    _normViSearch(str) {
        return String(str || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .trim();
    },

    _formatRankCode(code) {
        if (!code || code === 'unknown_ambiguous') return 'Chưa chọn kỹ thuật';
        if (code === 'unclassified') return 'Chưa phân loại';
        if (code === 'PT-DB') return 'PT-ĐB';
        return String(code);
    },

    _formatColumnCode(col) {
        if (!col) return '—';
        return col === 'DB' ? 'ĐB' : String(col);
    },

    async ensureCatalogLoaded() {
        if (this._catalogData) return this._catalogData;
        if (this._catalogLoading) return this._catalogLoading;
        this._catalogLoading = this._api('/api/surgery-approval/catalog', 'GET')
            .then(res => {
                if (res && res.catalog) {
                    const cat = res.catalog;
                    if (Array.isArray(cat.procedures)) {
                        cat.procedures = cat.procedures.map(p => {
                            const id = p.id || p.catalogEntryId || '';
                            const name = p.name || p.officialName || '';
                            const rankCode = p.rankCode || p.procedureClass || 'unclassified';
                            const rankLabel = p.rankLabel || (rankCode === 'unclassified' ? 'Chưa phân loại' : (rankCode || '—'));
                            const approachGroup = p.approachGroup || (String(id).startsWith('ROBOT') ? 'robot' : (String(id).startsWith('PTNS') ? 'noisoi' : 'mo'));
                            const approachLabel = approachGroup === 'robot' ? 'Robot' : (approachGroup === 'noisoi' ? 'Nội soi' : 'Mổ mở');
                            const codeStr = Array.isArray(p.dvktCodes) ? p.dvktCodes.join(' ') : '';
                            const _searchNorm = this._normViSearch(`${name} ${rankLabel} ${approachLabel} ${id} ${codeStr}`);
                            return {
                                ...p,
                                id,
                                name,
                                rankCode,
                                rankLabel,
                                approachGroup,
                                approachLabel,
                                _searchNorm
                            };
                        });
                    }
                    this._catalogData = cat;
                }
                if (res && res.config && Store._data) {
                    Store._data.surgeryApprovalConfig = res.config;
                    Store._saveLocal();
                }
                return this._catalogData;
            })
            .catch(err => {
                console.warn('[SurgeryApprovalPage] Catalog fetch warning:', err.message);
                return null;
            })
            .finally(() => {
                this._catalogLoading = null;
            });
        return this._catalogLoading;
    },

    _syncSurgeryInStore(updatedSurgery) {
        if (!updatedSurgery || !Store._data) return;
        this._captureApprovedSnapshotIfAny(updatedSurgery);
        const list = Store._data.surgeries || [];
        const idx = list.findIndex(s => Number(s.id) === Number(updatedSurgery.id));
        if (idx >= 0) {
            list[idx] = updatedSurgery;
        } else {
            list.push(updatedSurgery);
        }
        Store._data.surgeries = list;
        if (Store._serverSyncedData) {
            Store._serverSyncedData.surgeries = Store._clone(list);
        }
        Store._saveLocal();
    },

    // ── BƯỚC 1.6: Persistent Per-User Scope Banner Collapse ──
    _getScopeHiddenKey() {
        const u = Auth.getSession()?.username || 'user';
        return `ptdtt_sap_hide_scope_${u}`;
    },

    isScopeBannerHidden() {
        try { return localStorage.getItem(this._getScopeHiddenKey()) === '1'; } catch (_) { return false; }
    },

    setScopeBannerHidden(hidden) {
        try {
            if (hidden) localStorage.setItem(this._getScopeHiddenKey(), '1');
            else localStorage.removeItem(this._getScopeHiddenKey());
        } catch (_) {}
        this._scopeDetailOpen = false;
        App.renderCurrentPage();
    },

    toggleScopeDetail() {
        this._scopeDetailOpen = !this._scopeDetailOpen;
        App.renderCurrentPage();
    },

    toggleMoreFilters() {
        this._moreFiltersOpen = !this._moreFiltersOpen;
        App.renderCurrentPage();
    },

    toggleCanaryMobile() {
        this._canaryCollapsedMobile = !this._canaryCollapsedMobile;
        App.renderCurrentPage();
    },

    // ── Main Tab Render (BƯỚC 1.1 -> 1.6) ──
    render() {
        if (!this.isFeatureVisibleForCurrentUser()) {
            return `
            <div class="card" style="padding:36px 20px;text-align:center;">
                <h2 style="margin-bottom:8px;color:var(--text-heading);">${this._ico('🔒')} Tính năng đang trong giai đoạn kiểm thử Super Admin</h2>
                <p style="color:var(--text-secondary);font-size:14px;">Tab Duyệt mổ tại khoa hiện chỉ mở cho Super Admin kiểm thử trước khi triển khai toàn khoa.</p>
            </div>`;
        }

        (Store._data?.surgeries || []).forEach(s => this._captureApprovedSnapshotIfAny(s));

        const cfg = this.getConfig();
        const actor = this.getEffectiveActor(null);
        // BƯỚC 1.5: Ẩn tab "Ủy quyền BCN" & "Nhật ký duyệt" với người không phải BCN
        const isActorBcn = SAP_BCN_IDS.has(actor.staffId);
        if (!isActorBcn && (this._subtab === 'delegations' || (this._subtab === 'logs' && !actor.isSimulated))) {
            this._subtab = 'cases';
        }

        const scopeHidden = this.isScopeBannerHidden();
        const roleSummary = this._getActorWorkRoleSummary(actor);

        return `
        <div id="surgery-approval-page" class="sap-page">
            <div class="page-header">
                <div>
                    <h1 class="page-title">Duyệt mổ tại khoa</h1>
                    <p class="page-subtitle">Chuẩn bị hồ sơ tiền phẫu & phê duyệt chuyên môn nội bộ Khoa PT Đại trực tràng</p>
                </div>
                <div class="surg-header-actions">
                    ${scopeHidden ? `
                    <button type="button" class="sap-btn" onclick="SurgeryApprovalPage.setScopeBannerHidden(false)" title="Hiện thông tin phạm vi duyệt mổ nội bộ">
                        ${this._ico('ⓘ')} <span>Phạm vi duyệt khoa</span>
                    </button>` : ''}
                    <button type="button" class="sap-btn" onclick="App.navigate('surgery')">
                        ${this._ico('📅')} <span>Lịch mổ tuần</span>
                    </button>
                </div>
                <div class="sap-mobile-hdr-tools">
                    <button type="button" class="sap-mobile-more-btn" id="sap-mobile-more-btn" onclick="SurgeryApprovalPage.openMobileToolsSheet()" aria-label="Tiện ích Duyệt mổ tại khoa" title="Tiện ích">⋮</button>
                </div>
            </div>

            ${actor.isSimulated ? `
            <div class="sap-mobile-sim-banner" role="status">
                <span>${this._ico('🧪')} Đang mô phỏng: <strong>${Utils.escapeHtml(actor.title ? `${actor.title} ${actor.name}` : actor.name)}</strong></span>
                <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.setSimulatedRole('0')">Thoát mô phỏng</button>
            </div>` : ''}

            ${!scopeHidden ? `
            <div class="sap-scope-compact" role="region" aria-label="Phạm vi duyệt mổ nội bộ tại khoa">
                <div class="sap-scope-compact-main">
                    ${this._ico('🏥')}
                    <span><strong>Duyệt mổ nội bộ Khoa PTĐTT (= Bước 01–04 quy trình toàn viện HD.04.KHTH, độc lập HIS)</strong> — Nhãn Đã duyệt xác nhận hoàn tất rà soát tại khoa trước khi chuyển Bước 05 Khám tiền mê GMHS 1.</span>
                </div>
                <div class="sap-scope-compact-actions">
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleScopeDetail()" aria-expanded="${this._scopeDetailOpen}" aria-label="Chi tiết phạm vi độc lập HIS">
                        ${this._ico('ⓘ')} <span>Chi tiết</span>
                    </button>
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.setScopeBannerHidden(true)" aria-label="Ẩn thông báo phạm vi">
                        <span>Ẩn</span> <span aria-hidden="true">&times;</span>
                    </button>
                </div>
            </div>
            ${this._scopeDetailOpen ? `
            <div class="sap-scope-detail">
                Thực tế quy trình duyệt mổ chuyên môn nội bộ tại Khoa PT Đại trực tràng chính là phần chi tiết hóa <strong>Bước 01 đến Bước 04</strong> trong quy trình toàn viện (HD.04.KHTH — kiểm tra chỉ định, xếp cột phẫu thuật viên 2026, thuốc chống huyết khối, cận lâm sàng tiền phẫu và cam kết phẫu thuật), trước khi chuyển tiếp sang <strong>Bước 05 toàn viện (Khám tiền mê tại Khoa Gây mê hồi sức 1)</strong> và <strong>Bước 06–08 (Phòng KHTH / Ban Giám đốc duyệt trên HIS, in lưu HSBA)</strong>.
            </div>` : ''}` : ''}

            ${App.isSuperAdmin() ? this._renderCanaryToolbar(cfg) : (cfg.sandboxOnlyMode !== false ? `
            <div class="sap-canary-bar ${actor.isSimulated || this._mobileCanaryExpanded ? 'is-mobile-open' : 'is-mobile-collapsed'}" id="sap-staff-training-banner">
                <div class="sap-canary-header">
                    <div class="sap-canary-title">
                        ${this._ico('🧪')} <span>Chế độ Demo trên bệnh nhân giả [TEST] đến hết Chủ nhật 08/11/2026 — Dự kiến Thứ Hai 09/11/2026 áp dụng thực tế cho nhóm bệnh nhân mổ chương trình có lịch mổ (0% đụng bệnh nhân thật)</span>
                    </div>
                    ${this._canActorEditCases(actor) ? `
                    <div style="display:flex;flex-wrap:wrap;gap:8px;">
                        <button type="button" class="sap-btn sap-btn--primary" onclick="App.navigate('surgery'); setTimeout(() => { if (typeof SurgeryPage !== 'undefined') SurgeryPage.openForm(0, null, { sandbox: true }); }, 80);">
                            ${this._ico('📅')} <span>+ Tạo ca giả lập từ Lịch mổ</span>
                        </button>
                    </div>` : ''}
                </div>
                ${this._renderOwnRolePermissionSummary(actor)}
            </div>` : '')}

            <div class="sap-top-nav-row">
                <div class="sap-subtabs" role="tablist" aria-label="Chế độ xem Duyệt mổ tại khoa">
                    <button type="button" role="tab" aria-selected="${this._subtab === 'cases'}"
                        class="sap-subtab-btn ${this._subtab === 'cases' ? 'active' : ''}"
                        onclick="SurgeryApprovalPage.switchSubtab('cases')">
                        ${this._ico('📋')} <span>Danh sách ca</span>
                    </button>
                    ${isActorBcn ? `
                    <button type="button" role="tab" aria-selected="${this._subtab === 'delegations'}"
                        class="sap-subtab-btn ${this._subtab === 'delegations' ? 'active' : ''}"
                        onclick="SurgeryApprovalPage.switchSubtab('delegations')">
                        ${this._ico('🤝')} <span>Ủy quyền BCN</span>
                    </button>
                    <button type="button" role="tab" aria-selected="${this._subtab === 'logs'}"
                        class="sap-subtab-btn ${this._subtab === 'logs' ? 'active' : ''}"
                        onclick="SurgeryApprovalPage.switchSubtab('logs')">
                        ${this._ico('🛡️')} <span>Nhật ký duyệt</span>
                    </button>` : ''}
                </div>
                <div class="sap-role-context-bar">
                    <span>${this._ico('👤')} <strong>${Utils.escapeHtml(actor.title ? actor.title + ' ' + actor.name : actor.name)}</strong> · ${Utils.escapeHtml(roleSummary)}</span>
                    ${isActorBcn ? `
                    <button type="button" class="sap-btn" id="sap-btn-toggle-kpi" onclick="SurgeryApprovalPage.toggleDualKpiBar()">
                        ${this._ico('📊')} <span>KPI ${this._kpiBarOpen ? '▴' : '▾'}</span>
                    </button>` : ''}
                    ${this._filters.status !== 'all' ? `
                    <button type="button" class="sap-btn" id="sap-btn-show-all" onclick="SurgeryApprovalPage.setFilter('status', 'all')">
                        <span>Xem tất cả ca</span>
                    </button>` : `
                    <button type="button" class="sap-btn" id="sap-btn-back-my-work" onclick="SurgeryApprovalPage.setFilter('status', 'my_work')">
                        <span>Về Việc của tôi</span>
                    </button>`}
                </div>
            </div>

            ${isActorBcn && this._kpiBarOpen ? this._renderDualKpiBarHtml() : ''}

            <div id="sap-subtab-container">
                ${this._subtab === 'cases'
                    ? this._renderCasesSubtab(cfg, actor)
                    : this._subtab === 'delegations'
                        ? this._renderDelegationsSubtab()
                        : this._renderLogsSubtab()}
            </div>
        </div>`;
    },

    afterRender() {
        if (!this.isFeatureVisibleForCurrentUser()) return;
        if (!this._catalogData) {
            this.ensureCatalogLoaded().then(cat => {
                if (cat && App.currentPage === 'surgery-approval') {
                    App.renderCurrentPage();
                }
            });
        }
        if (this._subtab === 'logs' && !this._logsState) {
            this.loadAuditLogs();
        }
        if (this._kpiBarOpen && !this._kpiState && !this._kpiLoading) {
            this.loadDualKpiData();
        }
    },

    toggleDualKpiBar() {
        this._kpiBarOpen = !this._kpiBarOpen;
        if (this._kpiBarOpen && !this._kpiState) {
            this.loadDualKpiData();
        }
        App.renderCurrentPage();
    },

    setDualKpiMode(mode) {
        this._kpiMode = mode === 'approval' ? 'approval' : 'surgery';
        App.renderCurrentPage();
    },

    async loadDualKpiData() {
        if (this._kpiLoading) return;
        this._kpiLoading = true;
        try {
            const now = new Date();
            const yy = now.getFullYear();
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            const lastDay = new Date(yy, now.getMonth() + 1, 0).getDate();
            const fromStr = `${yy}-${mm}-01`;
            const toStr = `${yy}-${mm}-${String(lastDay).padStart(2, '0')}`;
            const cfg = this.getConfig();
            const includeTest = cfg.sandboxOnlyMode !== false ? '1' : '0';
            const res = await this._api(`/api/surgery-approval/kpi?from=${fromStr}&to=${toStr}&includeTest=${includeTest}`, 'GET');
            this._kpiState = { from: fromStr, to: toStr, ...(res || {}) };
        } catch (_) {
            this._kpiState = null;
        } finally {
            this._kpiLoading = false;
            if (App.currentPage === 'surgery-approval' && this._kpiBarOpen) {
                App.renderCurrentPage();
            }
        }
    },

    _renderDualKpiBarHtml() {
        const mode = this._kpiMode || 'surgery';
        const st = this._kpiState;
        const bySurg = st?.bySurgeryDate || {};
        const byApp = st?.byApprovalDate || {};
        return `
        <div class="sap-dual-kpi-bar" role="region" aria-label="KPI Duyệt mổ tách đôi theo Ngày mổ và Ngày duyệt">
            <div class="sap-dual-kpi-head">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong>${this._ico('📊')} KPI Duyệt mổ chương trình (${Utils.escapeHtml(st?.from || 'Tháng này')} → ${Utils.escapeHtml(st?.to || '')})</strong>
                    <button type="button" class="sap-chip ${mode === 'surgery' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.setDualKpiMode('surgery')">1. Theo Ngày mổ (Độ phủ lịch mổ)</button>
                    <button type="button" class="sap-chip ${mode === 'approval' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.setDualKpiMode('approval')">2. Theo Ngày quyết định duyệt (Khối lượng BCN)</button>
                </div>
                <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage._kpiState=null;SurgeryApprovalPage.loadDualKpiData();">↻ Làm mới</button>
            </div>
            ${!st ? `<div style="font-size:13px;color:var(--text-muted);padding:4px 0;">Đang tải chỉ số KPI hai chiều...</div>` : (mode === 'surgery' ? `
            <div class="sap-dual-kpi-metrics">
                <span class="sap-tag">Ca chương trình trong kỳ: <strong>${Number(bySurg.inScopeScheduledCases || 0)}</strong></span>
                <span class="sap-tag">Đã có tích xanh hợp lệ: <strong>${Number(bySurg.validGreenTickCases || 0)}</strong> (${Number(bySurg.coverageRatePct || 0)}%)</span>
                <span class="sap-tag">Đang chờ duyệt / duyệt lại: <strong>${Number(bySurg.pendingOrReapprovalCases || 0)}</strong></span>
                <span class="sap-tag">Chưa trình duyệt: <strong>${Number(bySurg.unsubmittedCases || 0)}</strong></span>
            </div>` : `
            <div class="sap-dual-kpi-metrics">
                <span class="sap-tag">Tổng quyết định BCN trong kỳ: <strong>${Number(byApp.totalApprovalDecisionsInPeriod || 0)}</strong></span>
                <span class="sap-tag">Duyệt lần đầu (<code>approve_initial</code>): <strong>${Number(byApp.initialApprovalsCount || 0)}</strong></span>
                <span class="sap-tag">Duyệt lại sau thay đổi (<code>approve_reapproval</code>): <strong>${Number(byApp.reapprovalsCount || 0)}</strong></span>
                <span class="sap-tag">Số ca duy nhất được BCN duyệt: <strong>${Number(byApp.uniqueCasesApprovedInPeriod || 0)}</strong></span>
            </div>`)}
        </div>`;
    },

    switchSubtab(tab) {
        this._subtab = tab;
        if (tab === 'logs') {
            this._logsState = null;
        }
        App.renderCurrentPage();
    },

    _getActorWorkRoleSummary(actor) {
        if (actor.staffId === SAP_CHIEF_ID) return 'Chờ duyệt & Cần xử lý';
        if (actor.staffId === SAP_DEPUTY_ID) return 'Chờ tiền duyệt & Cần xử lý';
        if (SAP_TRAINEE_IDS.has(actor.staffId)) return 'Ca tôi cần chuẩn bị';
        if (SAP_ATTENDING_IDS.has(actor.staffId)) return 'Ca chờ tôi xác nhận / trình';
        return 'Theo dõi ca mổ khoa';
    },

    _isCaseMyWork(s, actor) {
        if (!s || s.approachType === 'nsth') return false;
        const st = s.approval?.status || 'draft_unsubmitted';
        const sid = Number(actor.staffId || 0);
        const rooms = this._catalogData?.podRoster?.rooms || {};
        const rmInfo = rooms[s.podAssignment?.wardRoom || ''] || {};

        if (sid === SAP_CHIEF_ID) {
            if (['submitted', 'preapproved', 'emergency_exception_pending_ack', 'reapproval_required', 'post_approval_hold'].includes(st)) return true;
            if (Number(s.mainSurgeon) === sid && ['draft_unsubmitted', 'ready_for_attending', 'returned_for_revision', 'resubmit_required'].includes(st)) return true;
            return false;
        }
        if (sid === SAP_DEPUTY_ID) {
            const hasDel = this._hasActiveDelegationForDeputy();
            if (st === 'submitted') return true;
            if (hasDel && st === 'preapproved') return true;
            if (['emergency_exception_pending_ack', 'reapproval_required', 'post_approval_hold'].includes(st)) return true;
            if ((Number(s.mainSurgeon) === sid || Number(s.coordinatingAttendingStaffId) === sid) && ['draft_unsubmitted', 'ready_for_attending', 'returned_for_revision', 'resubmit_required'].includes(st)) return true;
            return false;
        }
        if (SAP_TRAINEE_IDS.has(sid)) {
            if (!['draft_unsubmitted', 'returned_for_revision', 'resubmit_required', 'reapproval_required'].includes(st)) return false;
            if (Number(s.assistSurgeon1) === sid || Number(s.podAssignment?.preparedByStaffId) === sid) return true;
            if (Array.isArray(rmInfo.residentStaffIds) && rmInfo.residentStaffIds.map(Number).includes(sid)) return true;
            // Match POD of trainee if assigned to any room in that POD
            const traineePods = new Set(
                Object.values(rooms)
                    .filter(r => Array.isArray(r.residentStaffIds) && r.residentStaffIds.map(Number).includes(sid))
                    .map(r => Number(r.podId))
            );
            if (s.podAssignment?.suggestedPodId && traineePods.has(Number(s.podAssignment.suggestedPodId))) return true;
            return false;
        }
        if (SAP_ATTENDING_IDS.has(sid)) {
            if (!['draft_unsubmitted', 'ready_for_attending', 'returned_for_revision', 'resubmit_required', 'reapproval_required'].includes(st)) return false;
            if (Number(s.mainSurgeon) === sid || Number(s.coordinatingAttendingStaffId) === sid) return true;
            return false;
        }
        return !this.isApprovalGreenTickValid(s);
    },

    _getSimulatorRoleOptions() {
        const staffMap = new Map((Store.getAll('staff') || []).map(st => [Number(st.id), st]));
        const colTag = {
            1: 'Trưởng khoa', 2: 'Phó TK', 3: 'ĐD Trưởng · Chỉ xem',
            4: 'Cột ĐB', 5: 'Cột ĐB', 6: 'Cột I',
            7: 'Cột II', 8: 'Cột II', 9: 'Cột II',
            10: 'Cột III', 11: 'Cột III', 12: 'Cột III'
        };
        const traineePodTag = {
            45: 'BSNT · HV Tổ 1', 46: 'BSNT · HV Tổ 1',
            16: 'BS học viên · Tổ 2', 44: 'BSNT · HV Tổ 2', 50: 'BS học viên · Tổ 2',
            43: 'BSNT · HV Tổ 3', 47: 'BSNT · HV Tổ 3', 48: 'BSNT · HV Tổ 3'
        };
        const dynamicIds = [
            1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12,
            45, 46, 16, 44, 50, 43, 47, 48,
            3
        ];
        const opts = [{ staffId: 0, tier: 'self', label: 'Tài khoản hiện tại', shortLabel: 'Tài khoản thật' }];
        for (const sid of dynamicIds) {
            const st = staffMap.get(sid);
            if (!st && !SAP_SIMULATOR_ROLES.some(r => r.staffId === sid)) continue;
            const fullName = st ? `${st.title ? st.title + ' ' : ''}${st.name}` : (SAP_SIMULATOR_ROLES.find(r => r.staffId === sid)?.label || `Nhân sự #${sid}`);
            const isTr = SAP_TRAINEE_IDS.has(sid);
            const roleHint = colTag[sid] || traineePodTag[sid] || (isTr ? 'BS học viên' : '');
            const tier = isTr ? 'trainee' : (sid === 3 ? 'readonly' : 'attending');
            const shortName = st ? st.name.split(' ').slice(-2).join(' ') : `#${sid}`;
            opts.push({
                staffId: sid,
                tier,
                fullName,
                roleHint,
                label: `Giả lập [TEST]: ${fullName}${roleHint ? ` (${roleHint})` : ''}`,
                shortLabel: `${shortName}${roleHint ? ` · ${roleHint}` : ''}`
            });
        }
        return opts;
    },

    _getDrawerSimulatorRoleOptions(s) {
        const allOpts = this._getSimulatorRoleOptions();
        const byId = new Map(allOpts.map(o => [o.staffId, o]));
        const picked = [];
        const pushOpt = (sid, suffix = '') => {
            const base = byId.get(Number(sid));
            if (!base || picked.some(x => x.staffId === base.staffId)) return;
            picked.push(suffix ? { ...base, shortLabel: `${base.shortLabel}${suffix}` } : base);
        };
        pushOpt(0);
        pushOpt(1);
        pushOpt(2);
        const mainSid = Number(s?.mainSurgeon || 0);
        if (mainSid && SAP_ATTENDING_IDS.has(mainSid) && !SAP_BCN_IDS.has(mainSid)) {
            pushOpt(mainSid, ' (BS chính ca này)');
        }
        const coordSid = Number(s?.coordinatingAttendingStaffId || 0);
        if (coordSid && SAP_ATTENDING_IDS.has(coordSid) && coordSid !== mainSid && !SAP_BCN_IDS.has(coordSid)) {
            pushOpt(coordSid, ' (BS phối hợp)');
        }
        const prepSid = Number(s?.podAssignment?.preparedByStaffId || 0);
        const assistSid = Number(s?.assistSurgeon1 || 0);
        const caseTraineeId = SAP_TRAINEE_IDS.has(prepSid) ? prepSid : (SAP_TRAINEE_IDS.has(assistSid) ? assistSid : 44);
        pushOpt(caseTraineeId, (caseTraineeId === prepSid || caseTraineeId === assistSid) ? ' (HV ca này)' : '');
        pushOpt(3);
        const activeSim = Number(this._simulatedStaffId || 0);
        if (activeSim > 0) pushOpt(activeSim);
        return picked;
    },

    _renderSimulatedRolePermissionCard() {
        const simId = Number(this._simulatedStaffId || 0);
        if (!simId) return '';
        const opt = this._getSimulatorRoleOptions().find(o => o.staffId === simId);
        const roleTitle = opt ? `${opt.fullName} (${opt.roleHint})` : `Nhân sự #${simId}`;

        if (SAP_TRAINEE_IDS.has(simId)) {
            return `
            <div class="sap-sim-perm-card" id="sap-sim-perm-card" role="region" aria-label="Quyền hạn của tài khoản Bác sĩ học viên đang giả lập">
                <div class="sap-sim-perm-header">
                    ${this._ico('🎓')} <strong>Quyền hạn tài khoản Học viên đang giả lập: ${Utils.escapeHtml(roleTitle)}</strong>
                    <span class="sap-tag">Chưa xếp cột PT · Rà sơ bộ hồ sơ</span>
                </div>
                <div class="sap-sim-perm-grid">
                    <div class="sap-sim-perm-col sap-sim-perm-col--allow">
                        <div class="sap-sim-perm-col-title">${this._ico('✅')} ĐƯỢC PHÉP THỰC HIỆN</div>
                        <ul class="sap-sim-perm-list">
                            <li>Xem hàng đợi <strong>Ca tôi cần chuẩn bị</strong> (ca phụ mổ 1 hoặc thuộc buồng bệnh Tổ đặc trách POD mình phụ trách).</li>
                            <li>Nhập & lưu nháp <strong>Bước ①</strong> (Buồng bệnh, Nhóm bệnh lý, tra cứu Kỹ thuật trong Danh mục DVKT phẫu thuật BVBD (321 kỹ thuật), Cấp độ khẩn) và <strong>Bước ②</strong> (04 nhóm Tiền sử theo Phiếu khám tiền mê BVBD, Kháng đông, Máu/Thiết bị, HMNT, Hồ sơ bệnh lý, dự thảo kế hoạch nguy cơ cao).</li>
                            <li>Tại <strong>Bước ③</strong>: Đánh dấu <strong>Đạt sơ bộ</strong> (<code>prepared_ok</code>) hoặc dùng <strong>Xác nhận nhanh</strong> cho 3 mục chung (XN tiền phẫu, Khám tiền mê/CLS, Thủ tục chuẩn bị mổ) — ghi nhận <em>"HV rà sơ bộ (chờ BS chính)"</em>.</li>
                            <li>Bấm <strong>Gửi BS chính xác nhận</strong> để chuyển ca sang <em>Chờ BS chính xác nhận</em> và báo thông báo cho BS mổ chính.</li>
                        </ul>
                    </div>
                    <div class="sap-sim-perm-col sap-sim-perm-col--deny">
                        <div class="sap-sim-perm-col-title">${this._ico('🔒')} BỊ KHÓA / CHẶN CỨNG (GIAO DIỆN & MÁY CHỦ 403)</div>
                        <ul class="sap-sim-perm-list">
                            <li><strong>Không đứng tên BS mổ chính</strong> trên lịch mổ.</li>
                            <li><strong>Không được xác nhận 2 mục dành riêng cho BS mổ chính</strong> ở Bước ③: <em>Đã xem phim / nội soi gốc (CK-04)</em> và <em>Cam kết phẫu thuật & tư vấn NB (CK-08)</em>; không được chốt trạng thái <code>verified_ok</code> của BS chính.</li>
                            <li><strong>Không được bấm Trình duyệt mổ</strong> hoặc <strong>Ngoại lệ cấp cứu</strong> lên Ban Chủ nhiệm khoa.</li>
                            <li><strong>Không có quyền BCN:</strong> Không thể Tiền duyệt, Duyệt, Trả về, Tạm hoãn, Thu hồi hay mở Ủy quyền BCN.</li>
                        </ul>
                    </div>
                </div>
            </div>`;
        }

        if (simId === 3) {
            return `
            <div class="sap-sim-perm-card" id="sap-sim-perm-card">
                <div class="sap-sim-perm-header">
                    ${this._ico('👀')} <strong>Quyền hạn đang giả lập: ${Utils.escapeHtml(roleTitle)}</strong>
                </div>
                <div style="font-size:13px;color:var(--text-secondary);">
                    <strong>✅ Được phép:</strong> Xem danh sách ca mổ, trạng thái duyệt khoa, dự trù máu/vật tư/HMNT và bảng kiểm tiền phẫu để phối hợp điều dưỡng chu phẫu. ·
                    <strong>🔒 Bị chặn cứng (403):</strong> Không chỉnh sửa chip lâm sàng, không tích bảng kiểm BS, không trình duyệt / phê duyệt.
                </div>
            </div>`;
        }

        if (simId === SAP_CHIEF_ID) {
            return `
            <div class="sap-sim-perm-card" id="sap-sim-perm-card">
                <div class="sap-sim-perm-header">${this._ico('🛡️')} <strong>Quyền hạn đang giả lập: ${Utils.escapeHtml(roleTitle)}</strong></div>
                <div style="font-size:13px;color:var(--text-secondary);">
                    <strong>✅ Toàn quyền Trưởng khoa:</strong> Xem Tóm tắt BCN 1 trang, <strong>Duyệt chính thức</strong> (cấp tích xanh duyệt khoa), <strong>Duyệt & mở ca kế tiếp</strong>, Xác nhận ngoại lệ cấp cứu, Trả về yêu cầu bổ sung, Tạm hoãn / Gỡ tạm hoãn, Thu hồi duyệt khoa, Cấp ủy quyền cho Phó TK, và mổ chính mọi hạng PT kể cả <strong>PT Robot</strong>.
                </div>
            </div>`;
        }

        if (simId === SAP_DEPUTY_ID) {
            const hasDel = this._hasActiveDelegationForDeputy();
            return `
            <div class="sap-sim-perm-card" id="sap-sim-perm-card">
                <div class="sap-sim-perm-header">${this._ico('🛡️')} <strong>Quyền hạn đang giả lập: ${Utils.escapeHtml(roleTitle)}</strong></div>
                <div style="font-size:13px;color:var(--text-secondary);">
                    <strong>✅ Quyền Phó Trưởng khoa (Cột ĐB):</strong> Xem Tóm tắt BCN 1 trang, <strong>Tiền duyệt</strong> hồ sơ, Trả về bổ sung, Tạm hoãn sau duyệt, Xác nhận hậu kiểm ca cấp cứu ngoại lệ; ${hasDel ? '<strong>ĐANG CÓ ỦY QUYỀN HỢP LỆ → Được Duyệt chính thức / Gỡ tạm hoãn / Thu hồi</strong>.' : '<strong>🔒 Chưa có ủy quyền hiệu lực từ Trưởng khoa → Chỉ Tiền duyệt, chưa cấp tích xanh Duyệt cuối</strong> (trừ khi bật Ủy quyền BCN).'}
                </div>
            </div>`;
        }

        return `
        <div class="sap-sim-perm-card" id="sap-sim-perm-card">
            <div class="sap-sim-perm-header">${this._ico('🩺')} <strong>Quyền hạn đang giả lập: ${Utils.escapeHtml(roleTitle)}</strong></div>
            <div style="font-size:13px;color:var(--text-secondary);">
                <strong>✅ Được phép (BS mổ chính):</strong> Xác nhận chính thức Bước ①–②–③ (bao gồm <strong>CK-04 Phim/nội soi gốc</strong> & <strong>CK-08 Cam kết PT</strong>), <strong>Trình duyệt mổ</strong> lên BCN (kiểm tra đúng cột phẫu thuật 2026 theo QĐ 1073/QĐ-BVBD; bán khẩn xét tối đa +01 cột theo quy ước Khoa), Báo ngoại lệ cấp cứu, Tạm hoãn ca đã duyệt. ·
                <strong>🔒 Bị chặn cứng (403):</strong> Không thể tự Tiền duyệt / Phê duyệt / Trả về / Gỡ tạm hoãn / Thu hồi duyệt khoa.
            </div>
        </div>`;
    },

    // ── Superadmin Canary Control & Zero-PHI Sandbox Toolbar (Zero <select> on mobile!) ──
    _renderCanaryToolbar(cfg) {
        const isLocked = cfg.rolloutAccessMode !== 'all_staff';
        const sandboxOnly = cfg.sandboxOnlyMode !== false;
        const sandboxCount = (Store._data?.surgeries || []).filter(s => s && s.isTestSandboxCase === true).length;
        const simOptions = this._getSimulatorRoleOptions();
        const attendingRowOpts = simOptions.filter(r => r.tier === 'self' || r.tier === 'attending');
        const traineeAndNurseOpts = simOptions.filter(r => r.tier === 'trainee' || r.tier === 'readonly');

        const actor = this.getEffectiveActor(null);
        const mobileCls = (actor.isSimulated || this._mobileCanaryExpanded) ? 'is-mobile-open' : 'is-mobile-collapsed';

        return `
        <div class="sap-canary-bar ${mobileCls}" id="sap-superadmin-toolbar">
            <div class="sap-canary-header">
                <div class="sap-canary-title">
                    ${this._ico('🛡️')} <span>Bảng Kiểm Thử Super Admin</span>
                    <span class="sap-canary-pill ${sandboxOnly ? 'sap-canary-pill--locked' : 'sap-canary-pill--live'}">
                        ${this._ico(sandboxOnly ? '🧪' : '🏥')} <span>${sandboxOnly ? 'Demo ca TEST đến CN 08/11 (0% BN thật · T2 09/11 mở ca thật)' : 'Lịch mổ thật'}</span>
                    </span>
                    <span class="sap-canary-pill ${isLocked ? 'sap-canary-pill--locked' : 'sap-canary-pill--live'}">
                        ${this._ico(isLocked ? '🔒' : '🌐')} <span>${isLocked ? 'Chỉ Super Admin' : 'Mở toàn khoa'}</span>
                    </span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                    <button type="button" class="sap-btn" id="sap-btn-create-from-schedule" onclick="App.navigate('surgery'); setTimeout(() => { if (typeof SurgeryPage !== 'undefined') SurgeryPage.openForm(0, null, { sandbox: true }); }, 80);">
                        ${this._ico('📅')} <span>+ Tạo ca giả lập từ Lịch mổ</span>
                    </button>
                    <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-seed-sandbox" onclick="SurgeryApprovalPage.seedSandboxCases(${sandboxCount > 0 ? 'true' : 'false'})">
                        ${this._ico('🎲')} <span>${sandboxCount > 0 ? `Tạo mới 16 ca TEST (${sandboxCount})` : 'Tạo 16 ca TEST'}</span>
                    </button>
                    <button type="button" class="sap-btn sap-btn--danger" id="sap-btn-clean-sandbox" onclick="SurgeryApprovalPage.cleanupSandboxCases()" ${sandboxCount === 0 ? 'disabled' : ''}>
                        ${this._ico('🧹')} <span>Xóa ca TEST</span>
                    </button>
                    <button type="button" class="sap-btn" onclick="SurgeryApprovalPage.toggleCanaryMobile()" aria-expanded="${!this._canaryCollapsedMobile}">
                        ${this._ico('⚙️')} <span>Cấu hình & Giả lập ${this._canaryCollapsedMobile ? '▾' : '▴'}</span>
                    </button>
                </div>
            </div>
            ${!this._canaryCollapsedMobile ? `
            <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border-default);display:flex;flex-direction:column;gap:10px;">
                <div class="sap-filter-sub-group">
                    <span class="sap-filter-sub-label">Nguồn dữ liệu:</span>
                    <button type="button" class="sap-chip ${sandboxOnly ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('sandboxOnlyMode', true)">Chỉ ca TEST</button>
                    <button type="button" class="sap-chip ${!sandboxOnly ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('sandboxOnlyMode', false)">Mở Lịch mổ thật</button>
                    <span class="sap-filter-sub-label" style="margin-left:8px;">Hiển thị:</span>
                    <button type="button" class="sap-chip ${cfg.rolloutAccessMode === 'superadmin_only' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('rolloutAccessMode', 'superadmin_only')">Chỉ Super Admin</button>
                    <button type="button" class="sap-chip ${cfg.rolloutAccessMode === 'all_staff' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('rolloutAccessMode', 'all_staff')">Mở toàn Khoa</button>
                    <span class="sap-filter-sub-label" style="margin-left:8px;">Cổng kiểm tra:</span>
                    <button type="button" class="sap-chip ${cfg.checklistMode === 'enforced_gate' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('checklistMode', 'enforced_gate')">Bắt buộc đủ mục</button>
                    <button type="button" class="sap-chip ${cfg.checklistMode === 'shadow_optional' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('checklistMode', 'shadow_optional')">Khuyến khích</button>
                    <span class="sap-filter-sub-label" style="margin-left:8px;">Tự suy TNM:</span>
                    <button type="button" class="sap-chip ${!cfg.enableAutoStageDerivation ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('enableAutoStageDerivation', false)">Tắt (Chờ thẩm định)</button>
                    <button type="button" class="sap-chip ${cfg.enableAutoStageDerivation ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.updateConfigField('enableAutoStageDerivation', true)">Bật AJCC 8/v9</button>
                </div>
                <div class="sap-filter-sub-group" id="sap-sim-attending-row">
                    <span class="sap-filter-sub-label">Giả lập vai trò (BCN & BS chính):</span>
                    ${attendingRowOpts.map(r => `
                    <button type="button" class="sap-chip ${Number(this._simulatedStaffId) === r.staffId ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.setSimulatedRole('${r.staffId}')">${Utils.escapeHtml(r.shortLabel)}</button>`).join('')}
                </div>
                <div class="sap-filter-sub-group" id="sap-sim-trainee-row">
                    <span class="sap-filter-sub-label">${this._ico('🎓')} Giả lập BS học viên & ĐD:</span>
                    ${traineeAndNurseOpts.map(r => `
                    <button type="button" class="sap-chip ${Number(this._simulatedStaffId) === r.staffId ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.setSimulatedRole('${r.staffId}')">${Utils.escapeHtml(r.shortLabel)}</button>`).join('')}
                </div>
                ${this._renderSimulatedRolePermissionCard()}
            </div>` : ''}
        </div>`;
    },

    async updateConfigField(field, value) {
        try {
            const res = await this._api('/api/surgery-approval/config', 'PUT', { [field]: value });
            if (res && res.config && Store._data) {
                Store._data.surgeryApprovalConfig = res.config;
                Store._saveLocal();
            }
            await Store._syncFromServer(true);
            if (typeof App !== 'undefined' && App.updateNavVisibility) {
                App.updateNavVisibility();
            }
            App.renderCurrentPage();
            Toast.success('Đã cập nhật cấu hình Duyệt mổ tại khoa');
        } catch (err) {
            Toast.error(err.message);
            App.renderCurrentPage();
        }
    },

    setSimulatedRole(staffIdStr) {
        if (typeof App === 'undefined' || !App.isSuperAdmin || !App.isSuperAdmin()) {
            this._simulatedStaffId = 0;
            return;
        }
        this._simulatedStaffId = parseInt(staffIdStr, 10) || 0;
        this._logsState = null;
        if (this._openCaseId) {
            const s = this._getCaseById(this._openCaseId);
            const actor = this.getEffectiveActor(s);
            this._bcnViewMode = this._shouldDefaultBcnSummary(s, actor) ? 'summary' : 'steps';
        }
        if (App.currentPage === 'surgery-approval') {
            App.renderCurrentPage();
        }
        if (this._openCaseId) {
            this._refreshOpenModal(this._openCaseId);
        }
    },

    async seedSandboxCases(replaceExisting = false) {
        try {
            const res = await this._api('/api/surgery-approval/sandbox/seed', 'POST', { replaceExisting: Boolean(replaceExisting) });
            await Store._syncFromServer(true);
            // Show all 16 seeded test cases immediately when Super Admin explicitly seeds sandbox
            this._filters.status = 'all';
            App.renderCurrentPage();
            const count = res.cases?.length || 16;
            if (res.alreadySeeded) {
                Toast.info(`Đã có sẵn ${count} ca mẫu [TEST] trong danh sách.`);
            } else if (replaceExisting) {
                Toast.success(`Đã làm mới ngẫu nhiên bộ ${count} ca TEST (0% bệnh nhân thật) đủ mọi tình huống!`);
            } else {
                Toast.success(`Đã khởi tạo ${count} ca TEST ngẫu nhiên Zero-PHI đủ mọi tình huống!`);
            }
        } catch (err) {
            Toast.error(err.message);
        }
    },

    async cleanupSandboxCases() {
        const ok = await Confirm.show({
            title: 'Dọn dẹp ca mẫu kiểm thử [TEST]',
            message: 'Xóa toàn bộ các ca mẫu <strong>[TEST] Zero-PHI</strong>, thông báo thử nghiệm và ủy quyền mẫu khỏi hệ thống? Dữ liệu ca mổ thực tế của khoa được giữ nguyên 100%.',
            icon: '🧹',
            type: 'danger',
            confirmText: 'Xóa ca mẫu [TEST]',
            cancelText: 'Hủy'
        });
        if (!ok) return;
        try {
            const res = await this._api('/api/surgery-approval/sandbox/cleanup', 'DELETE', {});
            await Store._syncFromServer(true);
            App.renderCurrentPage();
            Toast.success(`Đã dọn sạch ${res.removedCount || 0} bản ghi ca mẫu [TEST].`);
        } catch (err) {
            Toast.error(err.message);
        }
    },

    // ── BƯỚC 1.1..1.4 & BƯỚC 3.1: Queue Filtering, Sticky Date Groups, Risk Flags & 3-Line Cards ──
    setFilter(key, val) {
        this._filters[key] = val;
        App.renderCurrentPage();
    },

    _getEligibleSurgeries(cfg) {
        const all = Store._data?.surgeries || [];
        const rolloutDate = cfg.rolloutEffectiveSurgeryDate || '2026-11-09';
        const sandboxOnly = cfg.sandboxOnlyMode !== false;
        return all.filter(s => {
            if (!s || typeof s !== 'object') return false;
            const st = s.approval?.status;
            if (st === 'trashed_inactive' || st === 'not_in_scope') return false;
            if (!this.isInPhase1Scope(s)) return false;
            if (sandboxOnly) {
                if (s.isTestSandboxCase !== true || !this.canAccessSandboxCases()) return false;
                if (this._filters.scope === 'week' && typeof SurgeryPage !== 'undefined') {
                    const weekDates = SurgeryPage.getWeekDates().map(d => SurgeryPage.dateStr(d));
                    return weekDates.includes(s.date);
                }
                return true;
            }
            if (s.isTestSandboxCase === true) return Boolean(typeof App !== 'undefined' && App.isSuperAdmin && App.isSuperAdmin());
            if (st === 'legacy_exempt') return false;
            if (this._filters.scope === 'week' && typeof SurgeryPage !== 'undefined') {
                const weekDates = SurgeryPage.getWeekDates().map(d => SurgeryPage.dateStr(d));
                return weekDates.includes(s.date);
            }
            if (st && !['legacy_exempt', 'not_in_scope'].includes(st)) return true;
            return (s.date || '') >= rolloutDate;
        });
    },

    // Compute Deadline Text & Semantic Color (< 4h yellow, overdue red) — QĐ3: Mốc hạn duy nhất 16:00 ngày N-2
    _computeSlaDisplay(s, cfg) {
        const st = s.approval?.status || 'draft_unsubmitted';
        if (this.isApprovalGreenTickValid(s) || st === 'approved_with_exception') {
            return { text: 'Đã hoàn tất duyệt', icon: '✓', cls: 'sap-sla--done', isOverdue: false };
        }
        if (['submitted', 'preapproved'].includes(st)) {
            if (s.approval?.slaStatus === 'late') {
                return { text: 'Trình trễ hạn 16:00 N-2', icon: '⚠️', cls: 'sap-sla--soon', isOverdue: true };
            }
            return { text: 'Đã trình đúng hạn', icon: '✓', cls: 'sap-sla--done', isOverdue: false };
        }
        const dStr = s.date || '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) {
            return { text: 'Chưa rõ ngày mổ', icon: '🕒', cls: 'sap-sla--normal', isOverdue: false };
        }
        const [yy, mm, dd] = dStr.split('-').map(Number);
        const sla = cfg.slaConfig || {};
        const daysBefore = Number(sla.electiveDaysBefore ?? 2);
        const deadlineHour = Number(sla.electiveDeadlineHour ?? 16);
        const dl = new Date(yy, mm - 1, dd - daysBefore, deadlineHour, 0, 0);
        const now = new Date();
        const diffMs = dl.getTime() - now.getTime();
        const isToday = dl.getFullYear() === now.getFullYear() && dl.getMonth() === now.getMonth() && dl.getDate() === now.getDate();
        const pad2 = n => String(n).padStart(2, '0');
        const dayStr = isToday ? 'hôm nay' : `${pad2(dl.getDate())}.${pad2(dl.getMonth() + 1)}`;
        const hrStr = `${pad2(deadlineHour)}:00`;

        if (diffMs < 0) {
            const lateHrs = Math.max(1, Math.round(Math.abs(diffMs) / 3600000));
            return {
                text: `Quá hạn ${hrStr} ${dayStr} (trễ ${lateHrs} giờ)`,
                icon: '⛔',
                cls: 'sap-sla--overdue',
                isOverdue: true
            };
        }
        const remHrs = Math.floor(diffMs / 3600000);
        const remMins = Math.max(1, Math.floor((diffMs % 3600000) / 60000));
        if (diffMs < 4 * 3600000) {
            const sub = remHrs >= 1 ? `còn ${remHrs} giờ` : `còn ${remMins} phút`;
            return {
                text: `Hạn ${hrStr} ${dayStr} (${sub})`,
                icon: '⚠️',
                cls: 'sap-sla--soon',
                isOverdue: false
            };
        }
        const sub = remHrs < 36 ? ` (còn ${remHrs} giờ)` : '';
        return {
            text: `Hạn ${hrStr} ${dayStr}${sub}`,
            icon: '🕒',
            cls: 'sap-sla--normal',
            isOverdue: false
        };
    },

    // BƯỚC 3.1: Cờ rủi ro ưu tiên cho BCN ("xem ngoại lệ trước")
    _computeCaseRiskFlags(s, cfg) {
        const flags = [];
        const cc = s.clinicalClassification || {};
        const col = cc.columnCompliance || {};
        const chips = s.clinicalChips || {};
        const anti = chips.antithromboticPlan || {};
        const ck = s.preopChecklist || {};
        const app = s.approval || {};
        const st = app.status || 'draft_unsubmitted';
        const isExternalMain = s.mainSurgeon && !SAP_ATTENDING_IDS.has(Number(s.mainSurgeon)) && !SAP_TRAINEE_IDS.has(Number(s.mainSurgeon));

        if (st === 'emergency_exception_pending_ack' || cc.urgencyLevel === 'emergency_exception') {
            flags.push({ icon: '⚡', label: 'Ngoại lệ cấp cứu', severity: 'danger' });
        }
        if (col.systemCheck === 'over_column' || col.declaredMode === 'propose_over_column') {
            flags.push({ icon: '⚠️', label: 'Vượt cột PT', severity: 'danger' });
        }
        if (cc.pathologyGroup?.confirmedValue === 'cancer_confirmed') {
            const b3 = chips.contextChips?.cancerContext || {};
            const locs = b3.tumorLocation || [];
            const isRectal = locs.some(l => String(l).startsWith('rectum_') || l === 'anal_canal');
            if (isRectal && (!b3.crmStatus || ['crm_threatened_or_positive', 'unknown_no_pelvic_mri'].includes(b3.crmStatus))) {
                flags.push({
                    icon: '⚠️',
                    label: b3.crmStatus === 'crm_threatened_or_positive' ? 'K trực tràng CRM(+)' : 'K trực tràng chưa MRI',
                    severity: 'danger'
                });
            }
        }
        if (anti.confirmed && ['continued_per_plan', 'bridging_per_plan', 'unheld_urgent_risk'].includes(anti.mode)) {
            const lbl = anti.mode === 'bridging_per_plan' ? 'Kháng đông bắc cầu' : (anti.mode === 'continued_per_plan' ? 'Kháng đông tiếp tục' : 'Kháng đông chưa ngưng đủ');
            flags.push({ icon: '⚠️', label: lbl, severity: 'warn' });
        }
        const al = chips.allergyHistory || {};
        if (al.confirmed && al.status === 'present') {
            const alDet = String(al.allergenDetail || '').trim();
            if (al.reactionSeverity === 'severe_anaphylaxis') {
                flags.push({ icon: '🚨', label: `Tiền sử phản vệ${alDet ? `: ${alDet}` : ''}`, severity: 'danger' });
            } else if ((al.allergenGroups || []).includes('drug')) {
                flags.push({ icon: '💊', label: `Dị ứng thuốc${alDet ? `: ${alDet}` : ''}`, severity: 'danger' });
            }
        }
        const sh = chips.surgicalHistory || {};
        if (sh.confirmed && sh.status === 'present') {
            if ((sh.categories || []).includes('prior_anesthesia_or_transfusion_event')) {
                flags.push({ icon: '⚠️', label: 'Tai biến GMHS / truyền máu cũ', severity: 'warn' });
            }
            if (['noisoi', 'robot'].includes(s.approachType) && sh.abdominalScarType === 'open_laparotomy_scar') {
                flags.push({ icon: '🩹', label: 'Sẹo mổ mở cũ · lưu ý trocar', severity: 'warn' });
            }
        }
        const soc = chips.socialHabits || {};
        if (soc.confirmed) {
            if (soc.alcoholUse === 'dependent') {
                flags.push({ icon: '⚠️', label: 'Nghiện / lệ thuộc rượu', severity: 'warn' });
            }
            if (soc.substanceAbuse?.status === 'yes') {
                flags.push({ icon: '⚠️', label: 'Chất gây nghiện (+)', severity: 'warn' });
            }
        }
        const abnCount = Object.values(ck).filter(it => it && it.state === 'verified_abnormal_planned').length;
        if (abnCount > 0) {
            flags.push({ icon: '⚠️', label: `Có mục Bất thường (${abnCount})`, severity: 'warn' });
        }
        if (isExternalMain) {
            flags.push({ icon: '🤝', label: 'BS ngoài khoa', severity: 'warn' });
        }
        const slaInfo = this._computeSlaDisplay(s, cfg);
        if (app.slaStatus === 'late' || slaInfo.isOverdue) {
            flags.push({ icon: '⛔', label: 'Trễ hạn trình', severity: 'warn' });
        }
        return flags;
    },

    // Dossier completion progress ("Hồ sơ 16/17") — BƯỚC 1.4
    _computeDossierProgress(s) {
        const missing = this._computeMissingRequirements(s, { staffId: Number(s.mainSurgeon) || 8 });
        // Base total items: 4 in Step 1 + 7 base groups in Step 2 (C-04..C-10) + 5 independent CK in Step 3 = 16 (+1 when active context module B1..B4 = 17)
        const pgVal = s.clinicalClassification?.pathologyGroup?.confirmedValue || s.clinicalClassification?.pathologyGroup?.suggestedValue;
        const hasMod = ['benign_anorectal', 'benign_colorectal_abdominal', 'cancer_confirmed', 'neoplasm_suspected_or_special'].includes(pgVal);
        const total = hasMod ? 17 : 16;
        if (this.isApprovalGreenTickValid(s) || ['submitted', 'preapproved', 'approved_with_exception'].includes(s.approval?.status)) {
            return { done: total, total };
        }
        const done = Math.max(0, total - missing.length);
        return { done, total };
    },

    _renderCasesSubtab(cfg, actor) {
        const baseList = this._getEligibleSurgeries(cfg);
        const podFiltered = baseList.filter(s => {
            if (this._filters.podId !== 'all') {
                return String(s.podAssignment?.suggestedPodId || '') === String(this._filters.podId);
            }
            return true;
        });

        const matchBucket = (s, bucket) => {
            const st = s.approval?.status || 'draft_unsubmitted';
            if (bucket === 'my_work') return this._isCaseMyWork(s, actor);
            if (bucket === 'unsubmitted') return s.approachType !== 'nsth' && ['draft_unsubmitted', 'ready_for_attending', 'resubmit_required', 'legacy_unverified_manual_review'].includes(st);
            if (bucket === 'pending_bcn') return ['submitted', 'preapproved', 'reapproval_required'].includes(st);
            if (bucket === 'needs_attention') return ['returned_for_revision', 'revoked_by_bcn', 'post_approval_hold', 'emergency_exception_pending_ack', 'reapproval_required'].includes(st);
            if (bucket === 'approved_valid') return this.isApprovalGreenTickValid(s) || st === 'approved_with_exception';
            return true;
        };

        const cntMyWork = podFiltered.filter(s => matchBucket(s, 'my_work')).length;
        const cntUnsub = podFiltered.filter(s => matchBucket(s, 'unsubmitted')).length;
        const cntPending = podFiltered.filter(s => matchBucket(s, 'pending_bcn')).length;
        const cntAttention = podFiltered.filter(s => matchBucket(s, 'needs_attention')).length;
        const cntApproved = podFiltered.filter(s => matchBucket(s, 'approved_valid')).length;

        const q = (this._filters.search || '').trim().toLowerCase();
        const isActorBcn = SAP_BCN_IDS.has(actor.staffId);

        const filtered = podFiltered.filter(s => {
            if (this._filters.status !== 'all' && !matchBucket(s, this._filters.status)) return false;
            if (q) {
                const hay = `${s.patientName || ''} ${s.method || ''} ${s.diagnosis || ''} ${s.dvktCode || ''} ${s.dvktEntryId || ''} ${Utils.getStaffName(s.mainSurgeon) || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        }).sort((a, b) => {
            const dCmp = (a.date || '').localeCompare(b.date || '');
            if (dCmp !== 0) return dCmp;
            // BƯỚC 3.1: BCN sees cases with Risk Flags first within each date!
            if (isActorBcn) {
                const rA = this._computeCaseRiskFlags(a, cfg).length;
                const rB = this._computeCaseRiskFlags(b, cfg).length;
                if ((rB > 0) !== (rA > 0)) return rB - rA;
            }
            return Number(a.id) - Number(b.id);
        });

        const filterChips = [
            { key: 'my_work', label: 'Việc của tôi', count: cntMyWork },
            { key: 'unsubmitted', label: 'Chưa trình', count: cntUnsub },
            { key: 'pending_bcn', label: 'Chờ duyệt', count: cntPending },
            { key: 'needs_attention', label: 'Cần xử lý', count: cntAttention },
            { key: 'approved_valid', label: 'Đã duyệt', count: cntApproved }
        ];

        // Group by Surgery Date (BƯỚC 1.3)
        const groups = new Map();
        for (const s of filtered) {
            const dk = s.date || 'Chưa xếp ngày';
            if (!groups.has(dk)) groups.set(dk, []);
            groups.get(dk).push(s);
        }

        const hasExtraFilter = this._filters.podId !== 'all' || this._filters.scope !== 'all_open';

        return `
        <div class="sap-filter-toolbar">
            <div class="sap-filter-row-main">
                <div class="sap-filter-chips-wrap" role="group" aria-label="Bộ lọc trạng thái ca mổ">
                    ${filterChips.map(fc => `
                    <button type="button" class="sap-filter-chip ${this._filters.status === fc.key ? 'is-active' : ''}"
                        data-filter-chip="${fc.key}"
                        onclick="SurgeryApprovalPage.setFilter('status', '${fc.key}')">
                        <span>${Utils.escapeHtml(fc.label)}</span>
                        <span class="sap-filter-count">${fc.count}</span>
                    </button>`).join('')}
                </div>
                <div class="sap-filter-search-group">
                    <input id="sap-f-search" type="search" class="sap-input" placeholder="Tìm họ tên BN, phương pháp, BS mổ..."
                        aria-label="Tìm kiếm ca mổ"
                        value="${Utils.escapeHtml(this._filters.search)}"
                        oninput="SurgeryApprovalPage.setFilter('search', this.value)">
                    <button type="button" class="sap-btn ${hasExtraFilter ? 'sap-btn--primary' : ''}" id="sap-btn-more-filters"
                        aria-expanded="${this._moreFiltersOpen}"
                        onclick="SurgeryApprovalPage.toggleMoreFilters()">
                        <span>Lọc thêm ${this._moreFiltersOpen ? '▴' : '▾'}</span>
                    </button>
                </div>
            </div>
            ${this._moreFiltersOpen ? `
            <div class="sap-filter-more-drawer">
                <div class="sap-filter-sub-group" role="group" aria-label="Lọc theo nhóm buồng bệnh POD">
                    <span class="sap-filter-sub-label">Nhóm buồng (POD):</span>
                    ${[
                        { v: 'all', l: 'Tất cả POD' },
                        { v: '1', l: 'POD 1 (707, 718)' },
                        { v: '2', l: 'POD 2 (705..719)' },
                        { v: '3', l: 'POD 3 (708..710)' }
                    ].map(p => `<button type="button" class="sap-chip ${this._filters.podId === p.v ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.setFilter('podId', '${p.v}')">${Utils.escapeHtml(p.l)}</button>`).join('')}
                </div>
                <div class="sap-filter-sub-group" role="group" aria-label="Lọc theo phạm vi tuần">
                    <span class="sap-filter-sub-label">Phạm vi tuần:</span>
                    <button type="button" class="sap-chip ${this._filters.scope === 'all_open' ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.setFilter('scope', 'all_open')">Tất cả ca mở</button>
                    <button type="button" class="sap-chip ${this._filters.scope === 'week' ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.setFilter('scope', 'week')">Theo tuần lịch mổ</button>
                </div>
            </div>` : ''}
        </div>

        ${filtered.length > 0 ? Array.from(groups.entries()).map(([dateKey, items]) => this._renderDateGroupHtml(dateKey, items, cfg, actor)).join('') : `
        <div class="card" style="padding:32px 20px;text-align:center;">
            <div style="font-size:28px;margin-bottom:8px;">${this._ico('📋')}</div>
            <h3 style="color:var(--text-heading);margin-bottom:6px;font-size:16px;">
                ${this._filters.status === 'my_work' ? 'Không còn ca mổ nào chờ xử lý trong danh sách "Việc của tôi"' : 'Chưa có ca mổ nào khớp bộ lọc hiện tại'}
            </h3>
            <p style="color:var(--text-secondary);font-size:14px;margin-bottom:12px;">
                ${baseList.length > 0 && this._filters.status !== 'all'
                    ? `Hiện có tổng cộng <strong>${baseList.length} ca</strong> trong danh sách mở của khoa.`
                    : (App.isSuperAdmin() ? 'Bấm nút <strong>"Tạo 16 ca TEST"</strong> phía trên để khởi tạo dữ liệu mẫu đủ các tình huống lâm sàng.' : 'Các ca mổ dự kiến trên Lịch mổ tuần sẽ tự động hiển thị tại đây.')}
            </p>
            ${baseList.length > 0 && this._filters.status !== 'all' ? `
            <button type="button" class="sap-btn sap-btn--primary" onclick="SurgeryApprovalPage.setFilter('status', 'all')">
                Xem tất cả ${baseList.length} ca
            </button>` : ''}
        </div>`}`;
    },

    _formatStickyDateTitle(dateKey) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
        const [yy, mm, dd] = dateKey.split('-').map(Number);
        const d = new Date(yy, mm - 1, dd);
        const dayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
        const pad2 = n => String(n).padStart(2, '0');
        return `${dayNames[d.getDay()]} ${pad2(dd)}.${pad2(mm)}`;
    },

    _renderDateGroupHtml(dateKey, items, cfg, actor) {
        const unsubCount = items.filter(s => s.approachType !== 'nsth' && ['draft_unsubmitted', 'ready_for_attending', 'returned_for_revision', 'resubmit_required'].includes(s.approval?.status || 'draft_unsubmitted')).length;
        const pendingBcnCount = items.filter(s => ['submitted', 'preapproved', 'reapproval_required', 'emergency_exception_pending_ack'].includes(s.approval?.status)).length;
        const summaryParts = [`${items.length} ca`];
        if (unsubCount > 0) summaryParts.push(`${unsubCount} chưa trình`);
        if (pendingBcnCount > 0) summaryParts.push(`${pendingBcnCount} chờ duyệt`);

        return `
        <section class="sap-date-group" aria-label="Ngày mổ ${Utils.escapeHtml(dateKey)}">
            <div class="sap-date-sticky-header">
                <span>${this._ico('📅')} ${Utils.escapeHtml(this._formatStickyDateTitle(dateKey))} · ${Utils.escapeHtml(summaryParts.join(' · '))}</span>
            </div>
            <div class="sap-case-list">
                ${items.map(s => this._renderCaseCard(s, cfg, actor)).join('')}
            </div>
        </section>`;
    },

    _formatPodLabel(podId) {
        if (!podId) return '';
        const str = String(podId).trim();
        return /^\d+$/.test(str) ? `POD ${str}` : str.replace(/_/g, ' ');
    },

    // BƯỚC 1.4 & BƯỚC 3.1: Thẻ ca gọn 3 dòng (cả thẻ bấm được, bỏ nút "Mở hồ sơ", ẩn Số NV, vN, Chẩn đoán dài)
    _renderCaseCard(s, cfg, actor) {
        const isNsth = s.approachType === 'nsth';
        const roomStr = s.podAssignment?.wardRoom && s.podAssignment.wardRoom !== 'unassigned'
            ? `P.${s.podAssignment.wardRoom}`
            : 'Chưa xếp phòng';
        const podStr = s.podAssignment?.suggestedPodId ? ` (${this._formatPodLabel(s.podAssignment.suggestedPodId)})` : '';
        const pcClass = s.clinicalClassification?.procedureClass?.confirmedClass
            || s.clinicalClassification?.procedureClass?.suggestedClass
            || 'Chưa xếp hạng';
        const mainName = Utils.getStaffName(s.mainSurgeon) || 'Chưa chọn BS chính';
        const approachLabel = ({ mo: 'Mổ mở', noisoi: 'Nội soi', nsth: 'NSTH', robot: 'Robot' })[s.approachType] || s.approachType || '—';
        const wasEditedAfterApprove = Boolean(s.approval?.lastApprovedSnapshot) && !this.isApprovalGreenTickValid(s);
        const prog = this._computeDossierProgress(s);
        const pct = Math.min(100, Math.round((prog.done / Math.max(1, prog.total)) * 100));
        const sla = this._computeSlaDisplay(s, cfg);

        const isActorBcn = SAP_BCN_IDS.has(actor.staffId);
        const riskFlags = !isNsth ? this._computeCaseRiskFlags(s, cfg) : [];
        let riskPillHtml = '';
        if (!isNsth && (isActorBcn || riskFlags.length > 0)) {
            if (riskFlags.length === 0) {
                riskPillHtml = `<span class="sap-risk-pill sap-risk-pill--standard" title="Không có cờ ngoại lệ lâm sàng">${this._ico('✓')} <span>Hồ sơ chuẩn</span></span>`;
            } else {
                const top = riskFlags[0];
                const extra = riskFlags.length > 1 ? ` +${riskFlags.length - 1}` : '';
                const allTips = riskFlags.map(f => f.label).join(' · ');
                riskPillHtml = `<span class="sap-risk-pill sap-risk-pill--${top.severity}" title="${Utils.escapeHtml(allTips)}">${this._ico(top.icon)} <span>${Utils.escapeHtml(top.label + extra)}</span></span>`;
            }
        }

        const clickAttrs = !isNsth
            ? `role="button" tabindex="0" onclick="SurgeryApprovalPage.openCaseModal(${s.id})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();SurgeryApprovalPage.openCaseModal(${s.id});}" aria-label="Mở hồ sơ duyệt mổ bệnh nhân ${Utils.escapeHtml(Utils.normalizePatientName(s.patientName || ''))}"`
            : '';

        return `
        <article class="sap-case-card ${s.isTestSandboxCase ? 'sap-case-card--sandbox' : ''} ${isNsth ? 'sap-case-card--readonly' : ''}"
            data-approval-card-id="${s.id}" ${clickAttrs}>
            <div class="sap-card-line1">
                <div class="sap-card-patient">
                    ${s.isTestSandboxCase ? `<span class="sap-tag sap-tag--sandbox">TEST</span>` : ''}
                    <span>${Utils.escapeHtml(Utils.normalizePatientName(s.patientName || ''))}</span>
                    ${s.birthYear ? `<span class="sap-card-yob">(${Utils.escapeHtml(String(s.birthYear))})</span>` : ''}
                    ${wasEditedAfterApprove ? `<span class="sap-tag sap-tag--modified">${this._ico('🔄')} <span>Đã sửa sau khi duyệt</span></span>` : ''}
                </div>
                <div class="sap-card-badges">
                    ${riskPillHtml}
                    ${this.renderBadge(s)}
                </div>
            </div>
            <div class="sap-card-line2">
                <span><strong>${Utils.escapeHtml(roomStr + podStr)}</strong></span>
                <span aria-hidden="true">·</span>
                <span><strong>${Utils.escapeHtml(mainName)}</strong></span>
                <span aria-hidden="true">·</span>
                <span>${Utils.escapeHtml(approachLabel)}</span>
                <span aria-hidden="true">·</span>
                <span><strong>${Utils.escapeHtml(pcClass === 'Chưa xếp hạng' ? pcClass : this._formatRankCode(pcClass))}</strong></span>
            </div>
            <div class="sap-card-line3">
                <div class="sap-card-method" title="${Utils.escapeHtml(s.method || '')}">
                    ${Utils.escapeHtml(s.method || 'Chưa ghi phương pháp phẫu thuật')}
                    ${(s.approachType === 'robot' || s.surgeryType === 'robot') && typeof SurgeryPage !== 'undefined' && SurgeryPage._renderRobotCardDvktBadgeHtml ? ` ${SurgeryPage._renderRobotCardDvktBadgeHtml(s)}` : ''}
                </div>
                ${!isNsth ? `
                <div class="sap-card-metrics">
                    <span class="sap-progress-pill" title="Tiến độ hoàn thiện các mục chuẩn bị trước mổ">
                        <span>Hồ sơ ${prog.done}/${prog.total}</span>
                        <span class="sap-progress-bar-mini" aria-hidden="true"><span class="sap-progress-bar-fill ${prog.done >= prog.total ? 'is-done' : ''}" style="width:${pct}%"></span></span>
                    </span>
                    <span class="sap-sla-pill ${sla.cls}">
                        ${this._ico(sla.icon)} <span>${Utils.escapeHtml(sla.text)}</span>
                    </span>
                </div>` : ''}
            </div>
        </article>`;
    },

    // ── Subtab 2: Time-Bounded BCN Delegations (BCN Only) ──
    _renderDelegationsSubtab() {
        const dels = (Store._data?.approvalDelegations || []).slice().reverse();
        const actor = this.getEffectiveActor(null);
        const canCreate = actor.staffId === SAP_CHIEF_ID || App.isSuperAdmin();
        const nowIsoLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        const tomorrowIsoLocal = new Date(Date.now() + 24 * 3600000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        const curScope = this._delScopeDraft || 'all_departmental_surgeries';

        return `
        <div class="sap-section">
            <div class="sap-section-header">
                <h2 class="sap-section-title">${this._ico('🤝')} Quản lý Ủy quyền Phê duyệt Mổ (Trưởng khoa → Phó Trưởng khoa)</h2>
            </div>
            <p style="font-size:13.5px;color:var(--text-secondary);margin:0;">
                Phó Trưởng khoa (<strong>BSCKII. Vũ Khương An</strong>) thực hiện Tiền duyệt thường xuyên và chốt Phê duyệt tại khoa thay Trưởng khoa (<strong>TS. BSCKII. Nguyễn Phú Hữu</strong>) khi có bản ghi Ủy quyền đang trong khung giờ hiệu lực.
            </p>
            ${canCreate ? `
            <form onsubmit="SurgeryApprovalPage.submitDelegation(event)" class="sap-exec-box">
                <div class="sap-canary-grid">
                    <div class="sap-canary-field">
                        <label for="sap-del-from">Hiệu lực từ</label>
                        <input id="sap-del-from" name="effectiveFrom" type="datetime-local" class="sap-input" value="${nowIsoLocal}" required>
                    </div>
                    <div class="sap-canary-field">
                        <label for="sap-del-to">Hiệu lực đến</label>
                        <input id="sap-del-to" name="effectiveTo" type="datetime-local" class="sap-input" value="${tomorrowIsoLocal}" required>
                    </div>
                </div>
                <div class="sap-canary-field" style="margin-top:8px;">
                    <label>Phạm vi ủy quyền</label>
                    <input type="hidden" name="scope" id="sap-del-scope" value="${Utils.escapeHtml(curScope)}">
                    <div class="sap-chip-group">
                        <button type="button" class="sap-chip ${curScope === 'all_departmental_surgeries' ? 'sap-chip--selected' : ''}"
                            onclick="SurgeryApprovalPage._delScopeDraft='all_departmental_surgeries';App.renderCurrentPage();">Toàn bộ ca mổ thuộc Khoa PTĐTT</button>
                        <button type="button" class="sap-chip ${curScope === 'routine_only' ? 'sap-chip--selected' : ''}"
                            onclick="SurgeryApprovalPage._delScopeDraft='routine_only';App.renderCurrentPage();">Chỉ ca mổ thường quy / bán khẩn</button>
                    </div>
                </div>
                <div class="sap-canary-field" style="margin-top:8px;">
                    <label for="sap-del-reason">Lý do ủy quyền (công tác, hội nghị, nghỉ phép...)</label>
                    <input id="sap-del-reason" name="reason" class="sap-input" required minlength="5"
                        placeholder="Ví dụ: Đi công tác / Hội nghị ngoại khoa...">
                </div>
                <div style="display:flex;justify-content:flex-end;margin-top:8px;">
                    <button type="submit" class="sap-btn sap-btn--primary">
                        ${this._ico('✅')} <span>${actor.staffId === SAP_CHIEF_ID ? 'Cấp ủy quyền duyệt mổ' : 'Cấp ủy quyền mẫu [TEST]'}</span>
                    </button>
                </div>
            </form>` : ''}

            <div class="sap-desktop-table-wrap">
            <div class="sap-log-table-wrap">
                <table class="sap-log-table">
                    <thead>
                        <tr>
                            <th>Mã ủy quyền</th>
                            <th>Hiệu lực</th>
                            <th>Phạm vi & Lý do</th>
                            <th>Trạng thái</th>
                            <th>Thao tác</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${dels.length > 0 ? dels.map(d => {
                            const nowMs = Date.now();
                            const fMs = new Date(d.effectiveFrom).getTime();
                            const tMs = new Date(d.effectiveTo).getTime();
                            const isActive = !d.revokedAt && nowMs >= fMs && nowMs <= tMs;
                            const statusText = d.revokedAt
                                ? 'Đã thu hồi'
                                : (isActive ? 'Đang có hiệu lực' : (nowMs < fMs ? 'Chưa tới giờ' : 'Đã hết hạn'));
                            return `
                            <tr>
                                <td>
                                    <strong>${Utils.escapeHtml(d.delegationId)}</strong>
                                    ${d.isTestSandboxDelegation ? '<br><span class="sap-tag sap-tag--sandbox">TEST</span>' : ''}
                                </td>
                                <td>
                                    Từ: ${Utils.escapeHtml(d.effectiveFrom)}<br>
                                    Đến: ${Utils.escapeHtml(d.effectiveTo)}
                                </td>
                                <td>
                                    <strong>${d.scope === 'routine_only' ? 'Thường quy' : 'Toàn bộ ca khoa'}</strong><br>
                                    ${Utils.escapeHtml(d.reason || '')}
                                </td>
                                <td><strong>${statusText}</strong></td>
                                <td>
                                    ${!d.revokedAt && (actor.staffId === SAP_CHIEF_ID || (d.isTestSandboxDelegation && App.isSuperAdmin())) ? `
                                    <button type="button" class="sap-btn sap-btn--danger" onclick="SurgeryApprovalPage.revokeDelegation('${Utils.escapeHtml(d.delegationId)}')">
                                        Thu hồi
                                    </button>` : '—'}
                                </td>
                            </tr>`;
                        }).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--text-secondary);padding:20px;">Chưa có bản ghi ủy quyền nào.</td></tr>'}
                    </tbody>
                </table>
            </div>
            </div>
            <div class="sap-mobile-list-cards">
                ${dels.length > 0 ? dels.map(d => {
                    const nowMs = Date.now();
                    const fMs = new Date(d.effectiveFrom).getTime();
                    const tMs = new Date(d.effectiveTo).getTime();
                    const isActive = !d.revokedAt && nowMs >= fMs && nowMs <= tMs;
                    const statusText = d.revokedAt
                        ? 'Đã thu hồi'
                        : (isActive ? 'Đang có hiệu lực' : (nowMs < fMs ? 'Chưa tới giờ' : 'Đã hết hạn'));
                    const statusCls = isActive ? 'is-active' : (d.revokedAt ? 'is-revoked' : '');
                    const canRevoke = !d.revokedAt && (actor.staffId === SAP_CHIEF_ID || (d.isTestSandboxDelegation && App.isSuperAdmin()));
                    return `
                    <article class="sap-mobile-item-card">
                        <div class="sap-mi-top">
                            <strong>${Utils.escapeHtml(d.delegationId)} ${d.isTestSandboxDelegation ? '<span class="sap-tag sap-tag--sandbox">TEST</span>' : ''}</strong>
                            <span class="sap-mi-badge ${statusCls}">${statusText}</span>
                        </div>
                        <div class="sap-mi-title">${d.scope === 'routine_only' ? 'Thường quy' : 'Toàn bộ ca khoa'} · ${Utils.escapeHtml(d.reason || '')}</div>
                        <div class="sap-mi-meta">🕒 ${Utils.escapeHtml(d.effectiveFrom)} → ${Utils.escapeHtml(d.effectiveTo)}</div>
                        ${canRevoke ? `<div class="sap-mi-actions"><button type="button" class="sap-btn sap-btn--danger" onclick="SurgeryApprovalPage.revokeDelegation('${Utils.escapeHtml(d.delegationId)}')">Thu hồi ủy quyền</button></div>` : ''}
                    </article>`;
                }).join('') : '<div class="sap-empty-mobile">Chưa có bản ghi ủy quyền nào.</div>'}
            </div>
        </div>`;
    },

    async submitDelegation(e) {
        e.preventDefault();
        const f = new FormData(e.target);
        const session = Auth.getSession() || {};
        const cfg = this.getConfig();
        const isSimulating = Number(this._simulatedStaffId || 0) > 0 && Number(this._simulatedStaffId) !== Number(session.staffId || 0);
        const isSandboxDel = App.isSuperAdmin()
            && (cfg.rolloutAccessMode === 'superadmin_only' || cfg.sandboxOnlyMode !== false)
            && (Number(session.staffId) !== SAP_CHIEF_ID || isSimulating);
        const body = {
            effectiveFrom: f.get('effectiveFrom'),
            effectiveTo: f.get('effectiveTo'),
            scope: f.get('scope') || this._delScopeDraft || 'all_departmental_surgeries',
            reason: f.get('reason') || '',
            isTestSandboxDelegation: isSandboxDel
        };
        try {
            await this._api('/api/surgery-approval/delegations', 'POST', body, { allowSimulation: true });
            await Store._syncFromServer(true);
            App.renderCurrentPage();
            Toast.success('Đã tạo bản ghi Ủy quyền duyệt mổ thành công');
        } catch (err) {
            Toast.error(err.message);
        }
    },

    async revokeDelegation(delId) {
        try {
            await this._api(`/api/surgery-approval/delegations/${encodeURIComponent(delId)}/revoke`, 'POST', {
                reason: 'Thu hồi ủy quyền theo yêu cầu BCN'
            }, { allowSimulation: true });
            await Store._syncFromServer(true);
            App.renderCurrentPage();
            Toast.success('Đã thu hồi ủy quyền duyệt mổ');
        } catch (err) {
            Toast.error(err.message);
        }
    },

    // ── Subtab 3: Nhật ký duyệt (BCN-Only Hash-Chained Audit Journal) ──
    async loadAuditLogs() {
        try {
            const res = await this._api('/api/surgery-approval/logs?limit=150', 'GET', null, { allowSimulation: true });
            this._logsState = { ok: true, data: res };
        } catch (err) {
            this._logsState = { ok: false, error: err.message, status: err.status };
        }
        if (App.currentPage === 'surgery-approval' && this._subtab === 'logs') {
            const wrap = document.getElementById('sap-subtab-container');
            if (wrap) wrap.innerHTML = this._renderLogsSubtab();
        }
    },

    _renderLogsSubtab() {
        if (!this._logsState) {
            return `<div class="card" style="padding:28px;text-align:center;">${this._ico('⏳')} Đang xác thực quyền Ban Chủ nhiệm & kiểm tra tính toàn vẹn Nhật ký duyệt...</div>`;
        }
        if (!this._logsState.ok) {
            return `
            <div class="sap-alert sap-alert--danger">
                <strong>${this._ico('⛔')} Từ chối truy cập (HTTP ${this._logsState.status || 403}):</strong> ${Utils.escapeHtml(this._logsState.error)}
            </div>`;
        }
        const d = this._logsState.data;
        const entries = d.entries || [];
        return `
        <div class="sap-section">
            <div class="sap-section-header">
                <h2 class="sap-section-title">${this._ico('🛡️')} Nhật ký duyệt (Chỉ dành cho Trưởng khoa & Phó Trưởng khoa)</h2>
                <button type="button" class="sap-btn" onclick="SurgeryApprovalPage.loadAuditLogs()">${this._ico('🔄')} <span>Làm mới</span></button>
            </div>
            <div class="sap-alert ${d.chainValid ? 'sap-alert--success' : 'sap-alert--danger'}">
                <strong>${d.chainValid ? 'Chuỗi nhật ký SHA-256 toàn vẹn 100%' : 'Cảnh báo đứt gãy chuỗi nhật ký'}:</strong>
                Tổng số sự kiện: <strong>${d.totalEvents}</strong> · Mã kiểm định: <span class="sap-hash-mono">${Utils.escapeHtml((d.headHash || '').slice(0, 24))}…</span>
            </div>
            <div class="sap-desktop-table-wrap">
            <div class="sap-log-table-wrap">
                <table class="sap-log-table">
                    <thead>
                        <tr>
                            <th>Thứ tự</th>
                            <th>Thời điểm</th>
                            <th>Người thực hiện</th>
                            <th>Thao tác</th>
                            <th>Mã kiểm định</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${entries.length > 0 ? entries.map(e => `
                        <tr>
                            <td><strong>#${e.eventSeq}</strong></td>
                            <td>${Utils.escapeHtml((e.timestamp || '').replace('T', ' '))}</td>
                            <td>
                                <strong>${Utils.escapeHtml(e.actor?.name || '')}</strong>
                                ${(e.actor?.isSimulated || e.actor?.simulatedBySuperAdminStaffId) ? '<br><span class="sap-tag sap-tag--sandbox">Giả lập TEST</span>' : ''}
                            </td>
                            <td>
                                <strong>${Utils.escapeHtml(SAP_WAL_ACTION_LABELS[e.action] || e.action || '')}</strong>
                                ${e.surgeryId ? `<br>Hồ sơ #${e.surgeryId}` : ''}
                            </td>
                            <td class="sap-hash-mono">${Utils.escapeHtml((e.entryHash || '').slice(0, 20))}…</td>
                        </tr>`).join('') : '<tr><td colspan="5" style="text-align:center;padding:20px;">Chưa có sự kiện nào trong nhật ký duyệt.</td></tr>'}
                    </tbody>
                </table>
            </div>
            </div>
            <div class="sap-mobile-list-cards">
                ${entries.length > 0 ? entries.map(e => `
                <article class="sap-mobile-item-card">
                    <div class="sap-mi-top">
                        <strong>#${e.eventSeq} · ${Utils.escapeHtml(SAP_WAL_ACTION_LABELS[e.action] || e.action || '')}</strong>
                        ${e.surgeryId ? `<span class="sap-mi-badge">Hồ sơ #${e.surgeryId}</span>` : ''}
                    </div>
                    <div class="sap-mi-title">
                        ${Utils.escapeHtml(e.actor?.name || '')}
                        ${(e.actor?.isSimulated || e.actor?.simulatedBySuperAdminStaffId) ? ' <span class="sap-tag sap-tag--sandbox">Giả lập TEST</span>' : ''}
                    </div>
                    <div class="sap-mi-meta">🕒 ${Utils.escapeHtml((e.timestamp || '').replace('T', ' '))} · <span class="sap-hash-mono">${Utils.escapeHtml((e.entryHash || '').slice(0, 14))}…</span></div>
                </article>`).join('') : '<div class="sap-empty-mobile">Chưa có sự kiện nào trong nhật ký duyệt.</div>'}
            </div>
        </div>`;
    },

    // ── Case Retrieval & Modal Lifecycle Helpers ──
    _getCaseById(sid) {
        return (Store._data?.surgeries || []).find(x => Number(x.id) === Number(sid)) || null;
    },

    _onModalClosed() {
        this._openCaseId = null;
        this._isDraftDirty = false;
        this._pendingDraftPatch = null;
        this._catalogQuery = '';
        this._catalogBrowseOpen = false;
        this._catalogApproachFilter = 'all';
        this._catalogRankFilter = 'all';
        this._moreActionsOpen = false;
        this._activeActionDrawer = null;
        this._highlightFieldId = null;
        this._lastGateErrors = null;
        if (this._bulkUndoTimer) {
            clearTimeout(this._bulkUndoTimer);
            this._bulkUndoTimer = null;
        }
        this._bulkUndoExpiresAt = 0;
    },

    _shouldDefaultBcnSummary(s, actor) {
        if (!s || !actor || !SAP_BCN_IDS.has(Number(actor.staffId))) return false;
        const st = s.approval?.status || 'draft_unsubmitted';
        return ['submitted', 'preapproved', 'reapproval_required', 'emergency_exception_pending_ack', 'approved', 'approved_with_exception', 'post_approval_hold'].includes(st);
    },

    // Enrich cached approvedSnapshot from WAL logs when BCN opens a re-approval case
    async _hydrateApprovedSnapshotFromWal(s) {
        if (!s || !s.approval?.lastApprovedSnapshot) return;
        const targetRev = Number(s.approval.lastApprovedSnapshot.caseRevision || 0);
        const existing = this._getCachedApprovedSnapshot(s.id);
        if (existing && Number(existing.capturedAtRevision) === targetRev) return;
        try {
            const res = await this._api(`/api/surgery-approval/logs?surgeryId=${encodeURIComponent(s.id)}&includeSnapshot=1&limit=40`, 'GET', null, { allowSimulation: true });
            const entries = res?.entries || [];
            const match = entries.find(e => Number(e.surgeryId) === Number(s.id) && (['approve_routine', 'approve_initial', 'approve_reapproval'].includes(e.action) || Number(e.caseRevAfter) === targetRev) && e.committedStatePatch?.surgeryRecord);
            const rec = match?.committedStatePatch?.surgeryRecord;
            if (rec) {
                const snap = {
                    capturedAtRevision: rec.caseRevision,
                    date: rec.date || '',
                    method: rec.method || '',
                    diagnosis: rec.diagnosis || '',
                    mainSurgeon: Number(rec.mainSurgeon || 0),
                    urgencyLevel: rec.clinicalClassification?.urgencyLevel || 'elective',
                    pathologyGroup: rec.clinicalClassification?.pathologyGroup?.confirmedValue || '',
                    catalogEntryId: rec.clinicalClassification?.procedureClass?.confirmedCatalogEntryId || '',
                    comorbiditiesSummary: this._formatComorbiditiesSummary(rec.clinicalChips?.comorbidities),
                    surgicalHistorySummary: this._formatSurgicalHistorySummary(rec.clinicalChips?.surgicalHistory),
                    allergyHistorySummary: this._formatAllergyHistorySummary(rec.clinicalChips?.allergyHistory),
                    socialHabitsSummary: this._formatSocialHabitsSummary(rec.clinicalChips?.socialHabits),
                    antithromboticSummary: this._formatAntithromboticSummary(rec.clinicalChips?.antithromboticPlan),
                    stomaPlan: rec.clinicalChips?.stomaPlan?.value || '',
                    crmStatus: rec.clinicalChips?.contextChips?.cancerContext?.crmStatus || ''
                };
                this._approvedSnapCache[s.id] = snap;
                if (this._openCaseId === s.id) {
                    this._refreshOpenModal(s.id);
                }
            }
        } catch (_) {}
    },

    // ── BƯỚC 2.1, 3.2, 4.2: Open Case Right Drawer (Desktop min(1560px, 96vw) 2-Col / Mobile 100vw Full-Screen) ──
    async openCaseModal(surgeryId, opts = {}) {
        if (typeof Store !== 'undefined' && Store._dirtyCollections?.has('surgeries') && Array.isArray(Store._collectionSaveWaiters) && Store._collectionSaveWaiters.length) {
            await new Promise(resolve => Store._collectionSaveWaiters.push(resolve));
        }
        await this.ensureCatalogLoaded();
        const s = this._getCaseById(surgeryId);
        if (!s) {
            Toast.warning('Không tìm thấy ca mổ tương ứng.');
            return;
        }
        if (s.approachType === 'nsth') {
            Toast.info('Ca Nội soi tiêu hóa thuộc thẩm quyền phê duyệt của Khoa NSTH.');
            return;
        }
        this._captureApprovedSnapshotIfAny(s);
        this._openCaseId = s.id;
        this._catalogQuery = '';
        this._catalogBrowseOpen = false;
        this._catalogApproachFilter = 'all';
        this._catalogRankFilter = 'all';
        this._activeActionDrawer = null;
        this._moreActionsOpen = false;
        this._highlightFieldId = null;
        this._lastGateErrors = null;
        this._returnChipDraft = Array.isArray(s.approval?.returnFeedback?.chips) ? [...s.approval.returnFeedback.chips] : [];
        this._holdCatDraft = 'clinical_change';
        this._emLeaderDraft = 1;
        this._emChannelDraft = 'phone';
        this._emOwnerDraft = Number(s.mainSurgeon || 0);
        this._expandedSteps = { 1: null, 2: null, 3: null };

        const actor = this.getEffectiveActor(s);
        const notifType = String(opts.notifType || '');
        const returnedFields = this._computeReturnedHighlightFieldIds(s);

        if (opts.viewMode) {
            this._bcnViewMode = opts.viewMode;
        } else if (notifType === 'surgery_returned_for_revision' || s.approval?.status === 'returned_for_revision') {
            this._bcnViewMode = 'steps';
        } else {
            this._bcnViewMode = this._shouldDefaultBcnSummary(s, actor) ? 'summary' : 'steps';
        }

        // BƯỚC 4.2: Deep-link directly to relevant step from Bell Notification or Returned status
        const missing = this._computeMissingRequirements(s, actor);
        if (notifType === 'surgery_ready_for_attending' || s.approval?.status === 'ready_for_attending') {
            this._currentFocusStep = 3;
            this._expandedSteps[3] = true;
            this._highlightFieldId = 'sap-attending-only-box';
        } else if (returnedFields.size > 0) {
            const firstRet = Array.from(returnedFields)[0];
            const retStep = firstRet.startsWith('sap-ck-') ? 3 : (firstRet === 'sap-f-catalog' ? 1 : 2);
            this._currentFocusStep = retStep;
            this._expandedSteps[retStep] = true;
            this._highlightFieldId = firstRet;
        } else if (missing.length > 0) {
            this._currentFocusStep = missing[0].step;
            this._expandedSteps[missing[0].step] = true;
        } else {
            this._currentFocusStep = 3;
        }

        const titleText = `Hồ sơ duyệt mổ — ${Utils.normalizePatientName(s.patientName || '')}${s.birthYear ? ` (${s.birthYear})` : ''}`;
        Modal.open(titleText, this._buildCaseModalHtml(s));
        const overlay = document.getElementById('modal-overlay');
        const modal = document.getElementById('modal');
        if (overlay) overlay.classList.add('sap-drawer-overlay');
        if (modal) modal.classList.add('sap-drawer-right');

        if (SAP_BCN_IDS.has(actor.staffId) && s.approval?.lastApprovedSnapshot) {
            this._hydrateApprovedSnapshotFromWal(s);
        }
        if (this._highlightFieldId) {
            requestAnimationFrame(() => this._scrollToFieldInDrawer(this._highlightFieldId));
        }
    },

    _refreshOpenModal(surgeryId) {
        if (Number(this._openCaseId) !== Number(surgeryId)) return;
        const s = this._getCaseById(surgeryId);
        if (!s) return;
        const body = document.getElementById('modal-body');
        if (!body) return;
        const pane = body.querySelector('.sap-right-pane');
        const cols = body.querySelector('.sap-drawer-columns');
        const prevPaneTop = pane ? pane.scrollTop : 0;
        const prevColsTop = cols ? cols.scrollTop : 0;
        body.innerHTML = this._buildCaseModalHtml(s);
        const nextPane = body.querySelector('.sap-right-pane');
        const nextCols = body.querySelector('.sap-drawer-columns');
        if (nextPane && prevPaneTop > 0) nextPane.scrollTop = prevPaneTop;
        if (nextCols && prevColsTop > 0) nextCols.scrollTop = prevColsTop;
    },

    _scrollToFieldInDrawer(fieldId) {
        const el = document.getElementById(fieldId);
        if (!el) return;
        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    },

    jumpToStep(sid, stepNum, fieldId = null) {
        this._bcnViewMode = 'steps';
        this._currentFocusStep = Number(stepNum);
        this._expandedSteps[Number(stepNum)] = true;
        this._highlightFieldId = fieldId || `sap-step-card-${stepNum}`;
        this._refreshOpenModal(sid);
        requestAnimationFrame(() => this._scrollToFieldInDrawer(this._highlightFieldId));
    },

    toggleStepExpand(sid, stepNum) {
        const cur = this._expandedSteps[stepNum];
        this._expandedSteps[stepNum] = cur === true ? false : true;
        this._currentFocusStep = Number(stepNum);
        this._refreshOpenModal(sid);
    },

    setBcnViewMode(sid, mode) {
        this._bcnViewMode = mode;
        this._refreshOpenModal(sid);
    },

    // ── BƯỚC 3.2: Map Return Feedback Chips / Notes to Red-Highlighted Fields ──
    _computeReturnedHighlightFieldIds(s) {
        const set = new Set();
        if (s?.approval?.status !== 'returned_for_revision') return set;
        const fb = s.approval?.returnFeedback;
        if (!fb) return set;
        const combined = [...(fb.chips || []), fb.note || ''].join(' ').toLowerCase();
        if (combined.includes('tiền mê') || combined.includes('tim phổi') || combined.includes('ecg') || combined.includes('siêu âm tim')) {
            set.add('sap-ck-row-CK-02');
        }
        if (combined.includes('bệnh nền') || combined.includes('nội khoa') || combined.includes('tiền sử')) {
            set.add('sap-f-comorbidities');
        }
        if (combined.includes('mổ cũ') || combined.includes('sẹo') || combined.includes('vô cảm') || combined.includes('ngoại khoa')) {
            set.add('sap-f-surgical-history');
        }
        if (combined.includes('dị ứng') || combined.includes('phản vệ')) {
            set.add('sap-f-allergy-history');
        }
        if (combined.includes('thói quen') || combined.includes('thuốc lá') || combined.includes('gói/năm') || combined.includes('rượu') || combined.includes('chất gây nghiện')) {
            set.add('sap-f-social-habits');
        }
        if (combined.includes('chống huyết khối') || combined.includes('kháng đông') || combined.includes('kháng kết tập')) {
            set.add('sap-f-antithrombotic');
        }
        if (combined.includes('mri') || combined.includes('crm') || combined.includes('đường rò') || combined.includes('mdt') || combined.includes('liên chuyên khoa') || combined.includes('giai đoạn')) {
            set.add('sap-f-context-module');
            set.add('sap-ck-row-CK-04');
        }
        if (combined.includes('cột phẫu thuật') || combined.includes('ptv chính') || combined.includes('vượt cột') || combined.includes('kỹ thuật')) {
            set.add('sap-f-catalog');
        }
        if (combined.includes('máu') || combined.includes('stapler') || combined.includes('robot') || combined.includes('thiết bị')) {
            set.add('sap-f-blood-devices');
        }
        if (combined.includes('xét nghiệm') || combined.includes('đông máu')) {
            set.add('sap-ck-row-CK-01');
        }
        if (combined.includes('cam kết') || combined.includes('tư vấn')) {
            set.add('sap-ck-row-CK-08');
        }
        return set;
    },

    // ── Exact Client-Side Missing Requirements Engine (Matches Backend Gate 100%) ──
    _computeMissingRequirements(s, actor = null) {
        const effActor = actor || this.getEffectiveActor(s);
        const isTrainee = SAP_TRAINEE_IDS.has(Number(effActor?.staffId));
        const missing = [];
        const cc = s.clinicalClassification || {};
        const pgObj = cc.pathologyGroup || {};
        const pcObj = cc.procedureClass || {};
        const colObj = cc.columnCompliance || {};
        const chips = s.clinicalChips || {};
        const pa = s.podAssignment || {};
        const ck = s.preopChecklist || {};
        const urg = cc.urgencyLevel || 'elective';
        const isExternalMain = s.mainSurgeon && !SAP_ATTENDING_IDS.has(Number(s.mainSurgeon)) && !SAP_TRAINEE_IDS.has(Number(s.mainSurgeon));

        // Step ①: Phân loại
        if (!pa.wardRoom || !SAP_WARD_ROOMS.includes(pa.wardRoom)) {
            missing.push({ step: 1, fieldId: 'sap-f-ward-room', label: 'Chưa chọn buồng bệnh điều trị', code: 'C-01_WARD_ROOM_UNCONFIRMED' });
        }
        if (isExternalMain && !s.coordinatingAttendingStaffId) {
            missing.push({ step: 1, fieldId: 'sap-f-coord-attending', label: 'Chưa chọn BS chính Khoa PTĐTT phụ trách phối hợp', code: 'MISSING_COORDINATING_ATTENDING' });
        }
        if (urg === 'semi_urgent' && String(cc.semiUrgentClinicalReason || '').trim().length < 5) {
            missing.push({ step: 1, fieldId: 'sap-f-urgency', label: 'Chưa ghi lý do lâm sàng mổ bán khẩn', code: 'SEMI_URGENT_REASON_REQUIRED' });
        }
        const pgVal = pgObj.confirmedValue;
        if (!pgVal || pgVal === 'unknown') {
            missing.push({ step: 1, fieldId: 'sap-f-pathology-group', label: 'Chưa chọn nhóm bệnh lý chuyên khoa', code: 'PATHOLOGY_GROUP_UNCONFIRMED' });
        } else if (pgVal === 'other_confirmed' && String(pgObj.otherPathologyNote || '').trim().length < 10) {
            missing.push({ step: 1, fieldId: 'sap-f-pathology-group', label: 'Chưa ghi chi tiết nhóm bệnh lý khác (≥ 10 ký tự)', code: 'OTHER_PATHOLOGY_NOTE_REQUIRED' });
        }
        if (pcObj.isCustomOutsideCatalog === true || pcObj.isCustomProcedure === true) {
            const cName = String(pcObj.customProcedureName || '').trim();
            if (cName.length < 5 || cName.length > 240) {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi tên kỹ thuật ngoài Danh mục DVKT phẫu thuật BVBD (5–240 ký tự)', code: 'CUSTOM_PROCEDURE_NAME_REQUIRED' });
            }
            if (!pcObj.customReasonChip) {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa chọn lý do chọn kỹ thuật ngoài Danh mục DVKT phẫu thuật BVBD', code: 'CUSTOM_REASON_CHIP_REQUIRED' });
            } else if (pcObj.customReasonChip === 'other' && String(pcObj.customReasonNote || '').trim().length < 5) {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi rõ lý do khác cho kỹ thuật ngoài Danh mục DVKT phẫu thuật BVBD', code: 'CUSTOM_REASON_CHIP_REQUIRED' });
            }
            if (!pcObj.proposedClass) {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa chọn hạng phẫu thuật tự đề xuất', code: 'CUSTOM_PROPOSED_CLASS_REQUIRED' });
            }
            if (colObj.systemCheck === 'robot_certification_required') {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'BS mổ chính chưa có chứng nhận Phẫu thuật viên Robot tại khoa', code: 'ROBOT_CERTIFICATION_REQUIRED' });
            } else if (colObj.systemCheck === 'over_column') {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Mổ chương trình không được phép vượt cột BS mổ chính', code: 'OVER_COLUMN_NOT_ALLOWED_ELECTIVE' });
            }
        } else if (!pcObj.confirmedCatalogEntryId || !pcObj.confirmedClass) {
            missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa chọn kỹ thuật mổ trong Danh mục DVKT phẫu thuật BVBD (321 kỹ thuật)', code: 'CATALOG_ENTRY_REQUIRED' });
        } else {
            if (pcObj.confirmedClass === 'unclassified' && String(pcObj.unclassifiedNote || '').trim().length < 5) {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi chú hạng dự kiến cho kỹ thuật chưa phân loại', code: 'UNCLASSIFIED_NOTE_REQUIRED' });
            }
            if (colObj.systemCheck === 'robot_certification_required') {
                missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'BS mổ chính chưa có chứng nhận Phẫu thuật viên Robot tại khoa', code: 'ROBOT_CERTIFICATION_REQUIRED' });
            } else if (colObj.systemCheck === 'over_column') {
                if (urg === 'elective' || urg === 'elective_service') {
                    missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Mổ chương trình / yêu cầu không được phép vượt cột BS mổ chính', code: 'OVER_COLUMN_NOT_ALLOWED_ELECTIVE' });
                } else if (urg === 'semi_urgent') {
                    if (Number(colObj.columnStepDelta || 9) > 1) {
                        missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Mổ bán khẩn chỉ được trình vượt tối đa 01 cột phẫu thuật', code: 'OVER_COLUMN_EXCEEDS_MAX_ONE_STEP' });
                    } else if (String(colObj.overColumnRef || '').trim().length < 5 && !SAP_BCN_IDS.has(Number(colObj.privilegeVerifiedByStaffId))) {
                        missing.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa ghi lý do xin vượt 01 cột cho ca bán khẩn', code: 'OVER_COLUMN_JUSTIFICATION_REQUIRED' });
                    }
                }
            }
        }

        // Step ②: Lâm sàng (Cụm 2A Tiền sử C-04/08/09/10 + Cụm 2B Kế hoạch C-05/06/07 + 1 active context module)
        const comorb = chips.comorbidities || {};
        if (!comorb.confirmed || !(comorb.values || []).length) {
            missing.push({ step: 2, fieldId: 'sap-f-comorbidities', label: 'Chưa xác nhận tiền sử bệnh lý nội khoa', code: 'C-04_COMORBIDITIES_UNCONFIRMED' });
        } else if ((comorb.values || []).includes('other') && String(comorb.otherComorbidityNote || '').trim().length < 3) {
            missing.push({ step: 2, fieldId: 'sap-f-comorbidities', label: 'Chưa ghi rõ tên bệnh nền nội khoa khác (≥ 3 ký tự)', code: 'C-04_OTHER_NOTE_REQUIRED' });
        }

        const sh = chips.surgicalHistory || {};
        if (!sh.confirmed || !['none', 'present'].includes(sh.status)) {
            missing.push({ step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa xác nhận tiền sử ngoại khoa / vô cảm', code: 'C-08_SURGICAL_HISTORY_UNCONFIRMED' });
        } else if (sh.status === 'present') {
            const shCats = sh.categories || [];
            if (!shCats.length) {
                missing.push({ step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa chọn phân nhóm tiền sử phẫu thuật / vô cảm', code: 'C-08_SURGICAL_CATEGORIES_REQUIRED' });
            } else {
                const needScar = shCats.includes('prior_colorectal_stoma') || shCats.includes('prior_abdominal_pelvic');
                if (needScar && !['laparoscopic_scar', 'open_laparotomy_scar'].includes(sh.abdominalScarType)) {
                    missing.push({ step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa chọn loại sẹo mổ bụng cũ (Sẹo nội soi cũ / Sẹo mổ mở cũ)', code: 'C-08_ABDOMINAL_SCAR_REQUIRED' });
                }
                const needShDetail = shCats.includes('prior_extra_abdominal') || shCats.includes('prior_anesthesia_or_transfusion_event');
                if (needShDetail && String(sh.detailNote || '').trim().length < 3) {
                    missing.push({ step: 2, fieldId: 'sap-f-surgical-history', label: 'Chưa ghi rõ chi tiết mổ ngoài ổ bụng / tai biến GMHS cũ', code: 'C-08_SURGICAL_DETAIL_REQUIRED' });
                }
            }
        }

        const al = chips.allergyHistory || {};
        if (!al.confirmed || !['none', 'present'].includes(al.status)) {
            missing.push({ step: 2, fieldId: 'sap-f-allergy-history', label: 'Chưa xác nhận tiền sử dị ứng', code: 'C-09_ALLERGY_HISTORY_UNCONFIRMED' });
        } else if (al.status === 'present') {
            const alGrps = al.allergenGroups || [];
            if (!alGrps.length) {
                missing.push({ step: 2, fieldId: 'sap-f-allergy-history', label: 'Chưa chọn nhóm tác nhân dị ứng', code: 'C-09_ALLERGY_GROUP_REQUIRED' });
            }
            if (!['mild_moderate', 'severe_anaphylaxis'].includes(al.reactionSeverity)) {
                missing.push({ step: 2, fieldId: 'sap-f-allergy-history', label: 'Chưa chọn mức độ phản ứng dị ứng', code: 'C-09_ALLERGY_SEVERITY_REQUIRED' });
            }
            if ((alGrps.includes('drug') || al.reactionSeverity === 'severe_anaphylaxis') && String(al.allergenDetail || '').trim().length < 2) {
                missing.push({ step: 2, fieldId: 'sap-f-allergy-history', label: 'Bắt buộc ghi rõ tên thuốc / tác nhân dị ứng', code: 'ALLERGY_DETAIL_REQUIRED' });
            }
        }

        const soc = chips.socialHabits || {};
        const smk = soc.smoking || {};
        const sub = soc.substanceAbuse || {};
        if (!soc.confirmed
            || !['none', 'occasional', 'dependent'].includes(soc.alcoholUse)
            || !['no', 'current', 'former'].includes(smk.status)
            || !['no', 'yes'].includes(sub.status)) {
            missing.push({ step: 2, fieldId: 'sap-f-social-habits', label: 'Chưa xác nhận đủ thói quen (Rượu bia, Hút thuốc lá, Chất gây nghiện)', code: 'C-10_SOCIAL_HABITS_UNCONFIRMED' });
        } else {
            if (['current', 'former'].includes(smk.status)) {
                const pyNum = Number(smk.packYears);
                const validPy = typeof smk.packYears === 'number' && !Number.isNaN(pyNum) && pyNum >= 0.1 && pyNum <= 200.0;
                if (!validPy && !smk.packYearsUnknown) {
                    missing.push({ step: 2, fieldId: 'sap-f-social-habits', label: 'Chưa nhập số gói/năm hút thuốc lá (hoặc chọn Chưa rõ)', code: 'SMOKING_PACK_YEARS_REQUIRED' });
                }
            }
            if (sub.status === 'yes' && !String(sub.substanceNote || '').trim()) {
                missing.push({ step: 2, fieldId: 'sap-f-social-habits', label: 'Bắt buộc ghi rõ loại chất gây nghiện và tình trạng hiện tại', code: 'SUBSTANCE_DETAIL_REQUIRED' });
            }
        }

        if (!isTrainee && this._hasHighRiskPreopHistory(chips)) {
            const ck03 = ck['CK-03'] || {};
            if (ck03.state !== 'verified_abnormal_planned' || !String(ck03.clinicalPlanNote || '').trim()) {
                missing.push({
                    step: 2,
                    fieldId: 'sap-f-high-risk-plan',
                    label: 'Tiền sử nguy cơ cao bắt buộc BS chính ghi kế hoạch phối hợp GMHS / dự phòng tiền phẫu',
                    code: 'CK-03_HIGH_RISK_HISTORY_PLAN_REQUIRED'
                });
            }
        }

        const anti = chips.antithromboticPlan || {};
        if (!anti.confirmed || !anti.mode) {
            missing.push({ step: 2, fieldId: 'sap-f-antithrombotic', label: 'Chưa xác nhận kế hoạch thuốc chống huyết khối', code: 'C-05_ANTITHROMBOTIC_UNCONFIRMED' });
        } else if (anti.mode === 'continued_per_plan' && (!String(anti.drugName || '').trim() || !String(anti.approvingSpecialtyOrDoctor || '').trim() || !String(anti.planReferenceNote || '').trim())) {
            missing.push({ step: 2, fieldId: 'sap-f-antithrombotic', label: 'Chưa nhập đủ tên thuốc, bác sĩ duyệt và kế hoạch cầm máu', code: 'ANTITHROMBOTIC_DETAILS_REQUIRED' });
        } else if (anti.mode === 'held_per_plan' && (!String(anti.drugName || '').trim() || !String(anti.lastDoseAt || '').trim() || !String(anti.approvingSpecialtyOrDoctor || '').trim())) {
            missing.push({ step: 2, fieldId: 'sap-f-antithrombotic', label: 'Chưa nhập đủ tên thuốc, liều cuối và chuyên khoa duyệt ngưng thuốc', code: 'ANTITHROMBOTIC_DETAILS_REQUIRED' });
        } else if (anti.mode === 'bridging_per_plan' && (!String(anti.drugName || '').trim() || !String(anti.bridgingAgent || '').trim() || !String(anti.lastDoseAt || '').trim() || !String(anti.approvingSpecialtyOrDoctor || '').trim())) {
            missing.push({ step: 2, fieldId: 'sap-f-antithrombotic', label: 'Chưa nhập đủ chi tiết bắc cầu Heparin / LMWH', code: 'ANTITHROMBOTIC_DETAILS_REQUIRED' });
        } else if (anti.mode === 'unheld_urgent_risk') {
            if (urg === 'elective') {
                missing.push({ step: 2, fieldId: 'sap-f-antithrombotic', label: 'Thuốc chống huyết khối chưa ngưng đủ không được trình mổ chương trình', code: 'UNHELD_DRUG_NOT_FOR_ELECTIVE' });
            } else if (!String(anti.drugName || '').trim() || !String(anti.lastDoseAt || '').trim() || !String(anti.planReferenceNote || '').trim()) {
                missing.push({ step: 2, fieldId: 'sap-f-antithrombotic', label: 'Chưa ghi rõ tên thuốc, liều cuối và phương án cầm máu', code: 'ANTITHROMBOTIC_DETAILS_REQUIRED' });
            }
        }

        const bd = chips.bloodAndDevices || {};
        if (!bd.confirmed || !(bd.values || []).length) {
            missing.push({ step: 2, fieldId: 'sap-f-blood-devices', label: 'Chưa xác nhận dự trù máu và thiết bị đặc thù', code: 'C-06_BLOOD_DEVICES_UNCONFIRMED' });
        }

        const stoma = chips.stomaPlan || {};
        if (!stoma.confirmed || !stoma.value) {
            missing.push({ step: 2, fieldId: 'sap-f-stoma', label: 'Chưa xác nhận kế hoạch hậu môn nhân tạo (HMNT)', code: 'C-07_STOMA_UNCONFIRMED' });
        }

        // Active Context Module (B1..B4)
        const ctx = chips.contextChips || {};
        if (pgVal === 'benign_anorectal') {
            const b1 = ctx.fistulaContext || {};
            if (!['not_fistula', 'simple_fistula', 'complex_or_recurrent_fistula'].includes(b1.fistulaClassification)) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa phân loại bệnh lý hậu môn / đường rò', code: 'B1_FISTULA_CLASSIFICATION_REQUIRED' });
            } else if (['simple_fistula', 'complex_or_recurrent_fistula'].includes(b1.fistulaClassification)) {
                if (!['mri_fistula_done', 'pelvic_mri_done', 'endoanal_us_done', 'not_indicated_simple', 'other_note'].includes(b1.fistulaImaging)) {
                    missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa xác nhận hình ảnh học đường rò (MRI / siêu âm)', code: 'B1_FISTULA_IMAGING_REQUIRED' });
                } else if (b1.fistulaClassification === 'complex_or_recurrent_fistula' && b1.fistulaImaging === 'not_indicated_simple' && !String(b1.missingMriReason || '').trim()) {
                    missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do rò phức tạp chưa chụp MRI', code: 'B1_COMPLEX_FISTULA_MISSING_MRI_REASON' });
                }
            }
        }
        if (pgVal === 'benign_colorectal_abdominal' || stoma.value === 'stoma_closure') {
            const b2 = ctx.benignAbdominalContext || {};
            if (stoma.value === 'stoma_closure' && !['endoscopy_or_contrast_patent', 'confirmed_patent', 'stricture_planned_resection'].includes(b2.distalLimbCheck)) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa xác nhận lưu thông đầu dưới trước đóng HMNT', code: 'B2_DISTAL_LIMB_CHECK_REQUIRED' });
            }
            if (pgVal === 'benign_colorectal_abdominal' && (!b2.subType || !b2.bowelPrepPlan)) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa hoàn tất thông tin lành tính đại trực tràng & chuẩn bị ruột', code: 'B2_SUBTYPE_REQUIRED' });
            }
        }
        if (pgVal === 'cancer_confirmed') {
            const b3 = ctx.cancerContext || {};
            const locs = b3.tumorLocation || [];
            const st = b3.baselineClinicalStage || b3.clinicalStage || {};
            const tVal = st.cT || st.T || '';
            const nVal = st.cN || st.N || '';
            const mVal = st.cM || st.M || '';
            const isRectal = locs.some(l => String(l).startsWith('rectum_') || l === 'anal_canal');
            if (!locs.length) missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn vị trí khối u đại trực tràng', code: 'B3_TUMOR_LOCATION_REQUIRED' });
            if (!b3.preopHistology) missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn giải phẫu bệnh trước mổ', code: 'B3_HISTOLOGY_REQUIRED' });
            if (!(tVal && nVal && mVal)) missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn đủ giai đoạn lâm sàng cT / cN / cM', code: 'B3_CLINICAL_STAGE_REQUIRED' });
            if ([tVal, nVal, mVal].some(x => ['Tx', 'TX', 'Nx', 'NX', 'Mx', 'MX'].includes(x)) && !String(st.stagingNote || '').trim()) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do giai đoạn Tx / Nx / Mx', code: 'B3_UNKNOWN_STAGE_NOTE_REQUIRED' });
            }
            if (isRectal && !['crm_clear', 'crm_threatened_or_positive', 'unknown_no_pelvic_mri'].includes(b3.crmStatus)) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa xác nhận diện cắt vòng quanh (CRM) trên MRI chậu', code: 'CANCER_RECTAL_CRM_REQUIRED' });
            } else if (isRectal && b3.crmStatus === 'unknown_no_pelvic_mri' && !String(b3.crmNote || st.stagingNote || '').trim()) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do chưa đánh giá được CRM trên MRI chậu', code: 'B3_CRM_NOTE_REQUIRED' });
            }
            if (!b3.multimodalStatus || !b3.mdtReviewStatus) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa chọn điều trị đa mô thức / hội chẩn MDT', code: 'B3_MDT_STATUS_REQUIRED' });
            }
        }
        if (pgVal === 'neoplasm_suspected_or_special') {
            const b4 = ctx.specialNeoplasmContext || {};
            if (!b4.neoplasmCategory || !b4.biopsyStatus || !b4.extentEvaluation || !b4.mdtReviewStatus) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa hoàn tất thông tin U tân sinh đặc thù', code: 'B4_CATEGORY_REQUIRED' });
            } else if (b4.biopsyStatus === 'stenotic_or_bleeding_failed_biopsy' && !String(b4.missingBiopsyReason || '').trim()) {
                missing.push({ step: 2, fieldId: 'sap-f-context-module', label: 'Chưa ghi lý do chưa có GPB dương tính trước mổ', code: 'B4_MISSING_BIOPSY_REASON_REQUIRED' });
            }
        }

        // Step ③: 5 Independent Checklist Items (CK-01, CK-02, CK-06, CK-04, CK-08) + Stale Re-verify Check
        for (const syncCode of ['CK-03', 'CK-05', 'CK-07']) {
            if (!isTrainee && ck[syncCode]?.needsReverify === true) {
                missing.push({
                    step: 3,
                    fieldId: 'sap-step-card-3',
                    label: `Dữ liệu vừa thay đổi — cần BS chính xác nhận lại mục đồng bộ (${syncCode})`,
                    code: 'STALE_ATTENDING_REVERIFY_REQUIRED'
                });
            }
        }
        for (const meta of SAP_CK_INDEPENDENT_ITEMS) {
            if (isTrainee && meta.attendingOnly) continue;
            const item = ck[meta.code] || {};
            const st = item.state || 'unverified';
            if (!isTrainee && item.needsReverify === true) {
                missing.push({
                    step: 3,
                    fieldId: `sap-ck-row-${meta.code}`,
                    label: `Dữ liệu vừa thay đổi — cần BS chính xác nhận lại: ${meta.title}`,
                    code: 'STALE_ATTENDING_REVERIFY_REQUIRED'
                });
                continue;
            }
            const verifiedOk = SAP_ATTENDING_IDS.has(Number(item.verifiedByStaffId)) && ['verified_ok', 'verified_abnormal_planned', 'not_indicated', 'not_applicable'].includes(st);
            const traineeDone = isTrainee && st === 'prepared_ok';
            if (!verifiedOk && !traineeDone) {
                missing.push({
                    step: 3,
                    fieldId: `sap-ck-row-${meta.code}`,
                    label: meta.attendingOnly ? `BS chính chưa xác nhận: ${meta.title}` : `Chưa xác nhận: ${meta.title}`,
                    code: `${meta.code}_UNVERIFIED`
                });
                continue;
            }
            if (st === 'verified_abnormal_planned' && !String(item.clinicalPlanNote || '').trim()) {
                missing.push({ step: 3, fieldId: `sap-ck-row-${meta.code}`, label: `Chưa ghi kế hoạch xử trí bất thường: ${meta.title}`, code: `${meta.code}_CLINICAL_PLAN_NOTE_REQUIRED` });
            }
            if (meta.code === 'CK-01' && st === 'not_indicated' && String(item.clinicalPlanNote || '').trim().length < 5) {
                missing.push({ step: 3, fieldId: 'sap-ck-row-CK-01', label: 'Chưa ghi lý do không chỉ định xét nghiệm tiền phẫu', code: 'CK-01_NOT_INDICATED_REASON_REQUIRED' });
            }
            if (meta.code === 'CK-02') {
                const subs = item.subChecks || {};
                const okSub = k => {
                    const sv = subs[k] || 'unverified';
                    if (isTrainee) return sv !== 'unverified';
                    if (k === 'preAnesthesiaExam') return ['verified_ok', 'ready_for_preanesthesia', 'verified_abnormal_planned'].includes(sv);
                    return ['verified_ok', 'verified_abnormal_planned', 'not_indicated'].includes(sv);
                };
                for (const sk of ['preAnesthesiaExam', 'ecg', 'chestImaging', 'echo']) {
                    if (!okSub(sk)) {
                        missing.push({ step: 3, fieldId: 'sap-ck-row-CK-02', label: `Chưa xác nhận ${SAP_SUBCHECK_LABELS[sk]}`, code: `CK-02_${sk}_UNVERIFIED` });
                    }
                }
            }
        }
        return missing;
    },

    // ── Mục 2.4 (BS. An duyệt): Auto-Synchronize Confirmed Step ② Chips -> CK-03, CK-05, CK-07 ──
    _isStep2NeoplasmComplete(s, nextChips = null) {
        const pgVal = s.clinicalClassification?.pathologyGroup?.confirmedValue;
        const chips = nextChips || s.clinicalChips || {};
        const ctx = chips.contextChips || {};
        if (pgVal === 'cancer_confirmed') {
            const b3 = ctx.cancerContext || {};
            const locs = b3.tumorLocation || [];
            const st = b3.baselineClinicalStage || b3.clinicalStage || {};
            const tVal = st.cT || st.T || '';
            const nVal = st.cN || st.N || '';
            const mVal = st.cM || st.M || '';
            const isRectal = locs.some(l => String(l).startsWith('rectum_') || l === 'anal_canal');
            const crmOk = !isRectal || ['crm_clear', 'crm_threatened_or_positive', 'unknown_no_pelvic_mri'].includes(b3.crmStatus);
            return locs.length > 0 && Boolean(b3.preopHistology && tVal && nVal && mVal && crmOk && b3.multimodalStatus && b3.mdtReviewStatus);
        }
        if (pgVal === 'neoplasm_suspected_or_special') {
            const b4 = ctx.specialNeoplasmContext || {};
            return Boolean(b4.neoplasmCategory && b4.biopsyStatus && b4.extentEvaluation && b4.mdtReviewStatus);
        }
        if (pgVal === 'other_confirmed') {
            return String(s.clinicalClassification?.pathologyGroup?.otherPathologyNote || '').trim().length >= 10;
        }
        return false;
    },

    _buildSyncedStep2ChecklistPatch(s, actor, nextChips = null) {
        const effActor = actor || this.getEffectiveActor(s);
        const isTrainee = SAP_TRAINEE_IDS.has(Number(effActor.staffId));
        const isAttending = SAP_ATTENDING_IDS.has(Number(effActor.staffId)) || SAP_BCN_IDS.has(Number(effActor.staffId));
        if (!isTrainee && !isAttending) return null;

        const chips = nextChips || s.clinicalChips || {};
        const comorb = chips.comorbidities || {};
        const anti = chips.antithromboticPlan || {};
        const bd = chips.bloodAndDevices || {};
        const pgVal = s.clinicalClassification?.pathologyGroup?.confirmedValue;
        const ckPatch = {};

        // 1. C-04 + C-08 + C-09 + C-10 + C-05 -> CK-03 (High-risk history requires explicit plan, never auto-marked verified_ok — TC-21d)
        const isHighRisk = this._hasHighRiskPreopHistory(chips);
        if (isHighRisk) {
            const curCk03 = s.preopChecklist?.['CK-03'] || {};
            if (curCk03.state === 'verified_ok') {
                ckPatch['CK-03'] = { state: isTrainee ? 'prepared_ok' : 'unverified', clinicalPlanNote: curCk03.clinicalPlanNote || '' };
            }
        } else if (this._areStep2HistoryChipsRoutineConfirmed(chips)) {
            if (isTrainee) {
                ckPatch['CK-03'] = { state: 'prepared_ok' };
            } else {
                const needAbnPlan = ['continued_per_plan', 'bridging_per_plan'].includes(anti.mode);
                const planStr = this._formatAntithromboticSummary(anti);
                ckPatch['CK-03'] = needAbnPlan
                    ? { state: 'verified_abnormal_planned', clinicalPlanNote: planStr }
                    : { state: 'verified_ok', clinicalPlanNote: anti.mode === 'held_per_plan' ? planStr : '' };
            }
        }

        // 2. C-06 -> CK-07
        if (bd.confirmed && (bd.values || []).length > 0) {
            ckPatch['CK-07'] = { state: isTrainee ? 'prepared_ok' : 'verified_ok' };
        }

        // 3. Pathology / B3 / B4 -> CK-05
        if (['benign_anorectal', 'benign_colorectal_abdominal'].includes(pgVal)) {
            if (!isTrainee) {
                ckPatch['CK-05'] = { state: 'not_applicable' };
            }
        } else if (this._isStep2NeoplasmComplete(s, chips)) {
            ckPatch['CK-05'] = { state: isTrainee ? 'prepared_ok' : 'verified_ok' };
        }

        return Object.keys(ckPatch).length > 0 ? ckPatch : null;
    },

    // ── BƯỚC 2.8: Top 5 Frequent Procedures in Past 90 Days for Main Surgeon ──
    _getTopProceduresForSurgeon(s, catalogProcs) {
        if (!Array.isArray(catalogProcs) || catalogProcs.length === 0) return [];
        const procMap = new Map(catalogProcs.map(p => [p.id, p]));
        const counts = new Map();
        const cutoff = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
        const mainId = Number(s.mainSurgeon || 0);
        for (const item of (Store.getAll('surgeries') || [])) {
            if (!item || Number(item.mainSurgeon) !== mainId) continue;
            if ((item.date || '') < cutoff) continue;
            const cid = item.clinicalClassification?.procedureClass?.confirmedCatalogEntryId
                || item.clinicalClassification?.procedureClass?.suggestedCatalogEntryId;
            if (cid && procMap.has(cid)) {
                counts.set(cid, (counts.get(cid) || 0) + 1);
            }
        }
        const result = Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([cid]) => procMap.get(cid))
            .filter(Boolean);

        // Pad up to 5 with procedures matching suggestedId, method keywords & surgeon's column
        const pcMeta = s.clinicalClassification?.procedureClass || {};
        const suggestedId = pcMeta.suggestedCatalogEntryId || pcMeta.suggestedCatalogCode;
        if (suggestedId && procMap.has(suggestedId) && !result.some(p => p.id === suggestedId)) {
            result.unshift(procMap.get(suggestedId));
        }
        const rankMap = { 'PT-ĐB': 4, 'PT-DB': 4, 'PT-I': 3, 'PT-II': 2, 'PT-III': 1 };
        const colStr = s.clinicalClassification?.columnCompliance?.surgeonBaseColumn2026 || '';
        const colRank = ({ 'ĐB': 4, 'DB': 4, 'I': 3, '1': 3, 'II': 2, '2': 2, 'III': 1, '3': 1 })[colStr] || 4;
        const expandedMethod = String(s.method || '')
            .toLowerCase()
            .replace(/\bsigma\b/g, 'chậu hông')
            .replace(/cắt trước thấp trực tràng/g, 'cắt trực tràng thấp')
            .replace(/\+\s*tme\b/g, '+ nạo vét hạch')
            .replace(/\bhmnt\b/g, 'hậu môn nhân tạo');
        const mTokens = expandedMethod.split(/[\s,()/+-]+/).filter(w => w.length >= 2);
        const scored = catalogProcs
            .filter(p => !result.some(r => r.id === p.id))
            .filter(p => p.rankCode !== 'unclassified' && (rankMap[p.rankCode] || 1) <= colRank)
            .map(p => {
                const nm = String(p.name || '').toLowerCase();
                let sc = 0;
                for (const tk of mTokens) {
                    if (nm.includes(tk)) sc += 2;
                }
                if (s.approachType === 'robot') sc += nm.includes('robot') ? 5 : -3;
                else if (s.approachType === 'noisoi') sc += nm.includes('nội soi') ? 4 : -2;
                else if (s.approachType === 'mo' && (nm.includes('nội soi') || nm.includes('robot'))) sc -= 5;
                return { p, sc };
            })
            .sort((a, b) => b.sc - a.sc);
        for (const item of scored) {
            if (result.length >= 5) break;
            result.push(item.p);
        }
        return result.slice(0, 5);
    },

    _inferSuggestedCatalogProc(s) {
        const catalogProcs = this._catalogData?.procedures || [];
        if (!catalogProcs.length) return null;
        const pcObj = s.clinicalClassification?.procedureClass || {};
        const sugCode = pcObj.suggestedCatalogEntryId || pcObj.suggestedCatalogCode;
        if (sugCode) {
            const exact = catalogProcs.find(p => p.id === sugCode);
            if (exact) return exact;
        }
        const rankMap = { 'PT-ĐB': 4, 'PT-DB': 4, 'PT-I': 3, 'PT-II': 2, 'PT-III': 1 };
        const colStr = s.clinicalClassification?.columnCompliance?.surgeonBaseColumn2026 || '';
        const colRank = ({ 'ĐB': 4, 'DB': 4, 'PT-I': 3, 'I': 3, '1': 3, 'II': 2, '2': 2, 'III': 1, '3': 1 })[colStr] || 4;
        const expandedMethod = String(s.method || '')
            .toLowerCase()
            .replace(/\bsigma\b/g, 'chậu hông')
            .replace(/cắt trước thấp trực tràng/g, 'cắt trực tràng thấp')
            .replace(/\+\s*tme\b/g, '+ nạo vét hạch')
            .replace(/\bhmnt\b/g, 'hậu môn nhân tạo');
        const mTokens = expandedMethod.split(/[\s,()/+-]+/).filter(w => w.length >= 2);
        if (!mTokens.length) return null;
        let best = null;
        let bestScore = 0;
        for (const p of catalogProcs) {
            if (p.rankCode === 'unclassified' || (rankMap[p.rankCode] || 1) > colRank) continue;
            const nm = String(p.name || '').toLowerCase();
            let sc = 0;
            for (const tk of mTokens) {
                if (nm.includes(tk)) sc += 2;
            }
            if (s.approachType === 'robot') sc += nm.includes('robot') ? 5 : -4;
            else if (s.approachType === 'noisoi') sc += nm.includes('nội soi') ? 4 : -3;
            else if (s.approachType === 'mo' && (nm.includes('nội soi') || nm.includes('robot'))) sc -= 5;
            if (sc > bestScore) {
                bestScore = sc;
                best = p;
            }
        }
        return bestScore >= 4 ? best : null;
    },

    _getEffectiveStep2Suggestions(s) {
        const chips = s.clinicalChips || {};
        const comorb = chips.comorbidities || {};
        const sh = chips.surgicalHistory || {};
        const al = chips.allergyHistory || {};
        const soc = chips.socialHabits || {};
        const anti = chips.antithromboticPlan || {};
        const bd = chips.bloodAndDevices || {};
        const stoma = chips.stomaPlan || {};
        const diagLower = String(s.diagnosis || '').toLowerCase();
        const methodLower = String(s.method || '').toLowerCase();
        const combinedTxt = `${diagLower} ${methodLower}`;

        let comorbValues = Array.isArray(comorb.values) && comorb.values.length > 0 ? comorb.values : null;
        if (!comorb.confirmed && !comorbValues) {
            const sugArr = Array.isArray(comorb.suggestedValues) && comorb.suggestedValues.length > 0 ? comorb.suggestedValues : null;
            if (sugArr) {
                comorbValues = sugArr;
            } else {
                const inferred = [];
                if (diagLower.includes('tăng huyết áp') || /\btha\b/.test(diagLower)) inferred.push('hypertension');
                if (diagLower.includes('đái tháo đường') || diagLower.includes('tiểu đường') || /\bđtđ\b/.test(diagLower)) inferred.push('diabetes');
                if (diagLower.includes('mạch vành') || diagLower.includes('thiếu máu cơ tim') || diagLower.includes('tmcb') || diagLower.includes('stent')) inferred.push('ischemic_heart_cad');
                if (diagLower.includes('rối loạn nhịp') || diagLower.includes('rung nhĩ') || diagLower.includes('ngoại tâm thu')) inferred.push('arrhythmia');
                if (diagLower.includes('suy tim') || diagLower.includes('bệnh van tim') || diagLower.includes('hẹp van') || diagLower.includes('hở van')) inferred.push('valvular_heart_hf');
                if (diagLower.includes('tuyến giáp') || diagLower.includes('bướu giáp') || diagLower.includes('basedow') || diagLower.includes('suy giáp') || diagLower.includes('cường giáp')) inferred.push('thyroid_disease');
                if (diagLower.includes('copd') || diagLower.includes('hen phế quản') || diagLower.includes('bệnh phổi tắc nghẽn')) inferred.push('copd_asthma');
                if (diagLower.includes('lao phổi')) inferred.push('pulmonary_tb_sequelae');
                if (diagLower.includes('tbmmn') || diagLower.includes('đột quỵ') || diagLower.includes('nhồi máu não') || diagLower.includes('tai biến mạch máu não')) inferred.push('stroke_cva_sequelae');
                if (diagLower.includes('suy thận') || diagLower.includes('bệnh thận mạn')) inferred.push('ckd');
                if (diagLower.includes('xơ gan') || diagLower.includes('viêm gan mạn')) inferred.push('cirrhosis');
                if (diagLower.includes('thiếu máu') || diagLower.includes('suy kiệt')) inferred.push('anemia_malnutrition');
                comorbValues = inferred.length > 0 ? inferred : ['none'];
            }
        }

        let shStatus = sh.status || null;
        let shCategories = Array.isArray(sh.categories) && sh.categories.length > 0 ? sh.categories : [];
        if (!sh.confirmed && !shStatus) {
            if (sh.suggestedStatus) {
                shStatus = sh.suggestedStatus;
                shCategories = Array.isArray(sh.suggestedCategories) ? sh.suggestedCategories : [];
            } else if (['đóng hmnt', 'đóng hậu môn nhân tạo', 'lập lại lưu thông', 'miệng nối cũ'].some(k => combinedTxt.includes(k))) {
                shStatus = 'present';
                shCategories = ['prior_colorectal_stoma'];
            } else if (combinedTxt.includes('tái phát')) {
                shStatus = 'present';
                shCategories = ['rò hậu môn', 'trĩ', 'hậu môn', 'tầng sinh môn'].some(k => combinedTxt.includes(k))
                    ? ['prior_anorectal_perineal']
                    : ['prior_abdominal_pelvic'];
            } else {
                shStatus = 'none';
                shCategories = [];
            }
        }

        let alStatus = al.status || null;
        if (!al.confirmed && !alStatus) {
            alStatus = al.suggestedStatus || 'none';
        }

        const socHabits = (!soc.confirmed && !soc.alcoholUse && !soc.smoking?.status && !soc.substanceAbuse?.status)
            ? {
                alcoholUse: 'none',
                smoking: { status: 'no', packYears: null, packYearsUnknown: false },
                substanceAbuse: { status: 'no', substanceNote: null }
            }
            : null;

        const hasAnticoagHint = ['aspirin', 'clopidogrel', 'plavix', 'rivaroxaban', 'xarelto', 'warfarin', 'sintrom', 'dabigatran', 'apixaban', 'kháng đông', 'chống đông'].some(k => diagLower.includes(k));
        let antiMode = anti.mode || null;
        if (!anti.confirmed && !antiMode && !hasAnticoagHint) {
            antiMode = 'none_confirmed';
        }

        let bdValues = Array.isArray(bd.values) && bd.values.length > 0 ? bd.values : null;
        if (!bd.confirmed && !bdValues) {
            if (s.approachType === 'robot') bdValues = ['robot_instruments'];
            else if (methodLower.includes('longo')) bdValues = ['longo_stapler'];
            else if (methodLower.includes('nối máy') || methodLower.includes('cắt trước thấp') || methodLower.includes('lar') || methodLower.includes('cắt đại tràng')) bdValues = ['circular_linear_stapler'];
            else bdValues = ['basic_instruments_only'];
        }

        let stomaValue = stoma.value || null;
        if (!stoma.confirmed && !stomaValue) {
            if (methodLower.includes('đóng hmnt') || methodLower.includes('đóng hậu môn nhân tạo') || diagLower.includes('đóng hmnt')) stomaValue = 'stoma_closure';
            else if (methodLower.includes('mở hmnt') || methodLower.includes('làm hmnt')) stomaValue = 'planned_permanent_stoma';
            else stomaValue = 'no_stoma';
        }

        return { comorbValues, shStatus, shCategories, alStatus, socHabits, antiMode, bdValues, stomaValue };
    },

    // ── BƯỚC 2.6: Per-Step Suggestion Preview & 1-Tap Step Suggestion Confirm ──
    _buildStepSuggestions(s, stepNum) {
        const items = [];
        const cc = s.clinicalClassification || {};
        const pgObj = cc.pathologyGroup || {};
        const pcObj = cc.procedureClass || {};
        const chips = s.clinicalChips || {};
        const pa = s.podAssignment || {};

        if (stepNum === 1) {
            if (!pa.wardRoom && s.wardRoom && SAP_WARD_ROOMS.includes(String(s.wardRoom))) {
                items.push(`Buồng bệnh: P.${s.wardRoom}`);
            }
            if ((!pgObj.confirmedValue || pgObj.confirmedValue === 'unknown') && pgObj.suggestedValue && pgObj.suggestedValue !== 'unknown') {
                const m = SAP_PATHOLOGY_GROUPS.find(g => g.value === pgObj.suggestedValue);
                items.push(`Nhóm bệnh: ${m ? m.shortLabel : pgObj.suggestedValue}`);
            }
            if (!pcObj.confirmedCatalogEntryId) {
                const p = this._inferSuggestedCatalogProc(s);
                if (p) items.push(`Kỹ thuật: ${p.rankLabel} — ${p.name}`);
            }
        } else if (stepNum === 2) {
            const eff2 = this._getEffectiveStep2Suggestions(s);
            const comorb = chips.comorbidities || {};
            if (!comorb.confirmed && eff2.comorbValues && eff2.comorbValues.length > 0 && !eff2.comorbValues.includes('other')) {
                const lbls = eff2.comorbValues.map(v => this._comorbidityLabel(v)).join(', ');
                items.push(`Nội khoa: ${lbls}`);
            }
            const sh = chips.surgicalHistory || {};
            if (!sh.confirmed && eff2.shStatus) {
                if (eff2.shStatus === 'none') {
                    items.push('Ngoại khoa: Chưa từng mổ / vô cảm');
                } else if (eff2.shCategories.length > 0) {
                    const cLbls = eff2.shCategories.map(c => SAP_SURGICAL_CATEGORIES.find(x => x.value === c)?.label || c).join(', ');
                    items.push(`Ngoại khoa: ${cLbls}`);
                }
            }
            const al = chips.allergyHistory || {};
            if (!al.confirmed && eff2.alStatus === 'none') {
                items.push('Dị ứng: Chưa ghi nhận');
            }
            const soc = chips.socialHabits || {};
            if (!soc.confirmed && eff2.socHabits) {
                items.push('Thói quen: Không rượu · Không thuốc lá · Không chất gây nghiện');
            }
            const anti = chips.antithromboticPlan || {};
            if (!anti.confirmed && eff2.antiMode === 'none_confirmed') {
                items.push('Không dùng thuốc chống huyết khối');
            }
            const bd = chips.bloodAndDevices || {};
            if (!bd.confirmed && eff2.bdValues && eff2.bdValues.length > 0) {
                const lbls = eff2.bdValues.map(v => SAP_BLOOD_DEVICES.find(c => c.value === v)?.label || v).join(', ');
                items.push(`Máu & dụng cụ: ${lbls}`);
            }
            const stoma = chips.stomaPlan || {};
            if (!stoma.confirmed && eff2.stomaValue) {
                const lbl = SAP_STOMA_PLANS.find(c => c.value === eff2.stomaValue)?.label || eff2.stomaValue;
                items.push(`HMNT: ${lbl}`);
            }
        }
        return items;
    },

    // ── Build 2-Column Case Drawer HTML (BƯỚC 2.1, 2.2, 2.3, 3.2) ──
    _buildCaseModalHtml(s) {
        const cfg = this.getConfig();
        const actor = this.getEffectiveActor(s);
        const isActorBcn = SAP_BCN_IDS.has(actor.staffId);
        const canEdit = this._canActorEditCases(actor);
        const missing = this._computeMissingRequirements(s, actor);
        const step1Miss = missing.filter(m => m.step === 1);
        const step2Miss = missing.filter(m => m.step === 2);
        const step3Miss = missing.filter(m => m.step === 3);
        const returnedSet = this._computeReturnedHighlightFieldIds(s);

        const mainName = Utils.getStaffName(s.mainSurgeon) || 'Chưa phân công';
        const prepId = s.podAssignment?.preparedByStaffId || s.assistSurgeon1;
        const prepName = prepId ? Utils.getStaffName(prepId) : 'Chưa ghi nhận';
        const roomStr = s.podAssignment?.wardRoom && s.podAssignment.wardRoom !== 'unassigned' ? `P.${s.podAssignment.wardRoom}` : 'Chưa xếp phòng';
        const podStr = s.podAssignment?.suggestedPodId ? ` · ${this._formatPodLabel(s.podAssignment.suggestedPodId)}` : '';
        const approachLabel = ({ mo: 'Mổ mở', noisoi: 'Nội soi', robot: 'Robot' })[s.approachType] || s.approachType || '—';
        const wasEditedAfterApprove = Boolean(s.approval?.lastApprovedSnapshot) && !this.isApprovalGreenTickValid(s);
        const sla = this._computeSlaDisplay(s, cfg);

        const stepNavMeta = [
            { num: 1, title: '① Phân loại', miss: step1Miss.length },
            { num: 2, title: '② Lâm sàng', miss: step2Miss.length },
            { num: 3, title: '③ Bảng kiểm', miss: step3Miss.length }
        ];

        const simOpts = App.isSuperAdmin() && s.isTestSandboxCase ? this._getDrawerSimulatorRoleOptions(s) : [];

        return `
        <div class="sap-drawer-shell" data-case-drawer-id="${s.id}">
            <!-- Mobile Horizontal Stepper at Top (BƯỚC 2.1 Mobile) -->
            <div class="sap-mobile-stepper" role="navigation" aria-label="Tiến độ 3 bước chuẩn bị hồ sơ">
                ${stepNavMeta.map(st => `
                <button type="button" class="sap-step-nav-btn ${this._currentFocusStep === st.num && this._bcnViewMode === 'steps' ? 'is-current' : ''}"
                    onclick="SurgeryApprovalPage.jumpToStep(${s.id}, ${st.num})">
                    <span>${Utils.escapeHtml(st.title)}</span>
                    <span class="sap-step-nav-pill ${st.miss === 0 ? 'sap-step-nav-pill--done' : 'sap-step-nav-pill--todo'}">
                        ${st.miss === 0 ? this._ico('✓', 12) : `-${st.miss}`}
                    </span>
                </button>`).join('')}
            </div>

            <div class="sap-drawer-columns">
                <!-- Left Sticky Rail (385-420px Desktop) -->
                <aside class="sap-left-rail" aria-label="Tóm tắt ca mổ và điều hướng bước">
                    <div class="sap-rail-summary">
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                            ${this.renderBadge(s)}
                            ${s.isTestSandboxCase ? `<span class="sap-tag sap-tag--sandbox">TEST</span>` : ''}
                        </div>
                        ${wasEditedAfterApprove ? `<span class="sap-tag sap-tag--modified">${this._ico('🔄')} <span>Đã sửa sau khi duyệt</span></span>` : ''}
                        <div class="sap-rail-patient">${Utils.escapeHtml(Utils.normalizePatientName(s.patientName || ''))}${s.birthYear ? ` (${s.birthYear})` : ''}</div>
                        <div class="sap-rail-meta">
                            <div>Ngày mổ: <strong>${Utils.escapeHtml(Utils.formatDate ? Utils.formatDate(s.date) : (s.date || '—'))}</strong> · <strong>${Utils.escapeHtml(approachLabel)}</strong></div>
                            <div>Buồng: <strong>${Utils.escapeHtml(roomStr + podStr)}</strong></div>
                            <div>BS mổ chính: <strong>${Utils.escapeHtml(mainName)}</strong></div>
                            <div>HV chuẩn bị: <strong>${Utils.escapeHtml(prepName)}</strong></div>
                            <div>Phương pháp: <strong>${Utils.escapeHtml(s.method || '—')}</strong></div>
                            <div>Chẩn đoán: <strong>${Utils.escapeHtml(s.diagnosis || '—')}</strong></div>
                        </div>
                        <div class="sap-sla-pill ${sla.cls}" style="align-self:flex-start;margin-top:4px;">
                            ${this._ico(sla.icon)} <span>${Utils.escapeHtml(sla.text)}</span>
                        </div>
                    </div>

                    ${isActorBcn ? `
                    <div style="display:flex;flex-direction:column;gap:6px;">
                        <button type="button" class="sap-step-nav-btn ${this._bcnViewMode === 'summary' ? 'is-current' : ''}"
                            onclick="SurgeryApprovalPage.setBcnViewMode(${s.id}, 'summary')">
                            <span>${this._ico('⚡')} Tóm tắt duyệt BCN</span>
                            <span class="sap-step-nav-pill sap-step-nav-pill--done">1 trang</span>
                        </button>
                        <button type="button" class="sap-step-nav-btn ${this._bcnViewMode === 'steps' ? 'is-current' : ''}"
                            onclick="SurgeryApprovalPage.setBcnViewMode(${s.id}, 'steps')">
                            <span>${this._ico('📝')} Hồ sơ chi tiết 3 bước</span>
                            <span class="sap-step-nav-pill ${missing.length === 0 ? 'sap-step-nav-pill--done' : 'sap-step-nav-pill--todo'}">${missing.length === 0 ? this._ico('✓', 12) : `-${missing.length}`}</span>
                        </button>
                    </div>` : ''}

                    <nav class="sap-step-nav" aria-label="Điều hướng 3 bước chuẩn bị">
                        ${stepNavMeta.map(st => `
                        <button type="button" class="sap-step-nav-btn ${this._bcnViewMode === 'steps' && this._currentFocusStep === st.num ? 'is-current' : ''}"
                            onclick="SurgeryApprovalPage.jumpToStep(${s.id}, ${st.num})">
                            <span>${Utils.escapeHtml(st.title)}</span>
                            <span class="sap-step-nav-pill ${st.miss === 0 ? 'sap-step-nav-pill--done' : 'sap-step-nav-pill--todo'}">
                                ${st.miss === 0 ? `${this._ico('✓', 12)} Đủ` : `Còn ${st.miss}`}
                            </span>
                        </button>`).join('')}
                    </nav>

                    ${simOpts.length > 0 ? `
                    <div class="sap-rail-summary" style="gap:6px;">
                        <div style="font-size:13px;font-weight:700;color:var(--text-secondary);">${this._ico('🎭')} Đổi nhanh vai trò [TEST]:</div>
                        <div class="sap-chip-group">
                            ${simOpts.map(r => `
                            <button type="button" class="sap-chip ${Number(this._simulatedStaffId) === r.staffId ? 'sap-chip--selected' : ''}"
                                style="padding:5px 9px;font-size:13px;"
                                onclick="SurgeryApprovalPage.setSimulatedRole('${r.staffId}')">${Utils.escapeHtml(r.shortLabel)}</button>`).join('')}
                        </div>
                    </div>` : ''}
                </aside>

                <!-- Right Scrollable Content Pane -->
                <div class="sap-right-pane">
                    ${this._renderTopCaseAlertsHtml(s, returnedSet)}
                    ${this._activeActionDrawer ? this._renderActionSubDrawer(s, actor) : ''}
                    ${this._bcnViewMode === 'summary' && isActorBcn
                        ? this._renderBcnExecutiveSummaryHtml(s, cfg, actor, missing)
                        : `
                        ${this._renderStep1Html(s, actor, canEdit, step1Miss, returnedSet)}
                        ${this._renderStep2Html(s, actor, canEdit, step2Miss, returnedSet)}
                        ${this._renderStep3Html(s, actor, canEdit, step3Miss, returnedSet)}
                        `}
                </div>
            </div>

            ${this._renderStickyFooterHtml(s, cfg, actor, missing)}
        </div>`;
    },

    _renderTopCaseAlertsHtml(s, returnedSet) {
        const blocks = [];
        const app = s.approval || {};
        if (app.activeHold) {
            const catLbl = SAP_HOLD_CATEGORIES.find(c => c.value === app.activeHold.holdCategory)?.label || app.activeHold.holdCategory;
            blocks.push(`
            <div class="sap-alert sap-alert--warning">
                <strong>${this._ico('⏸️')} Ca mổ đang Tạm hoãn tại khoa (${Utils.escapeHtml(catLbl)}):</strong>
                ${Utils.escapeHtml(app.activeHold.holdReason || '')} — Người đặt: <strong>${Utils.escapeHtml(Utils.getStaffName(app.activeHold.heldByStaffId) || '')}</strong>
            </div>`);
        }
        if (app.status === 'returned_for_revision' && app.returnFeedback) {
            const chips = (app.returnFeedback.chips || []).join(' · ');
            blocks.push(`
            <div class="sap-alert sap-alert--danger">
                <strong>${this._ico('↩️')} BCN yêu cầu bổ sung (${Utils.escapeHtml(Utils.getStaffName(app.returnFeedback.returnedByStaffId) || 'BCN')}):</strong>
                ${chips ? `<div>• ${Utils.escapeHtml(chips)}</div>` : ''}
                ${app.returnFeedback.note ? `<div>• Hướng dẫn: <strong>${Utils.escapeHtml(app.returnFeedback.note)}</strong></div>` : ''}
                ${returnedSet.size > 0 ? `<div style="margin-top:4px;font-size:13px;">Các mục liên quan đã được tô viền đỏ bên dưới để anh/chị cập nhật nhanh.</div>` : ''}
            </div>`);
        }
        if (this._lastGateErrors && this._lastGateErrors.length > 0) {
            blocks.push(`
            <div class="sap-alert sap-alert--danger" id="sap-gate-error-banner" role="alert">
                <strong>${this._ico('⚠️')} Chưa thể trình duyệt — vui lòng hoàn tất ${this._lastGateErrors.length} mục sau (bấm để nhảy tới):</strong>
                <div class="sap-jump-list">
                    ${this._lastGateErrors.map(it => `
                    <button type="button" class="sap-jump-link" onclick="SurgeryApprovalPage.jumpToStep(${s.id}, ${it.step}, '${it.fieldId}')">
                        <span>• ${Utils.escapeHtml(it.label)}</span>
                        <span>Bước ${it.step} →</span>
                    </button>`).join('')}
                </div>
            </div>`);
        }
        return blocks.join('');
    },

    // ── BƯỚC 2.2, 2.6, 2.8: Step ① Phân loại (Urgency · Pathology Group · Catalog 309 + Inline Column Check) ──
    _renderStep1Html(s, actor, canEdit, stepMiss, returnedSet) {
        const cc = s.clinicalClassification || {};
        const pgObj = cc.pathologyGroup || {};
        const pcObj = cc.procedureClass || {};
        const colObj = cc.columnCompliance || {};
        const pa = s.podAssignment || {};
        const urg = cc.urgencyLevel || 'elective';
        const pgConfirmed = pgObj.confirmedValue;
        const pgSuggested = pgObj.suggestedValue;
        const hasReturnedInStep1 = returnedSet.has('sap-f-catalog');

        // Auto-collapse when complete unless user explicitly expanded or highlighted
        const isAutoCollapsed = stepMiss.length === 0 && !hasReturnedInStep1 && this._expandedSteps[1] !== true && this._highlightFieldId !== 'sap-f-catalog';
        const pgShort = SAP_PATHOLOGY_GROUPS.find(g => g.value === pgConfirmed)?.shortLabel || pgConfirmed || '';
        const urgShort = SAP_URGENCY_OPTIONS.find(u => u.value === urg)?.shortLabel || urg;
        const colSummaryShort = colObj.systemCheck === 'over_column' ? '⚠️ Vượt cột' : '✓ Đúng cột';

        if (isAutoCollapsed && this._expandedSteps[1] !== true) {
            return `
            <button type="button" id="sap-step-card-1" class="sap-step-collapsed-bar" onclick="SurgeryApprovalPage.toggleStepExpand(${s.id}, 1)">
                <span>${this._ico('✓')} Bước ① Phân loại: ${Utils.escapeHtml(`${pgShort} · ${this._formatRankCode(pcObj.confirmedClass)} · ${colSummaryShort} · ${urgShort}`)}</span>
                <span>Mở sửa ▾</span>
            </button>`;
        }

        const suggestions = canEdit ? this._buildStepSuggestions(s, 1) : [];
        const catalogProcs = this._catalogData?.procedures || [];
        const effSuggestedProc = !pcObj.confirmedCatalogEntryId ? this._inferSuggestedCatalogProc(s) : null;
        const topProcs = this._getTopProceduresForSurgeon(s, catalogProcs);
        const selectedProc = catalogProcs.find(p => p.id === pcObj.confirmedCatalogEntryId) || effSuggestedProc;

        // Inline 1-line Column Verification Pill (BƯỚC 2.2: NO big green banner when OK!)
        const sysCheck = colObj.systemCheck || 'within_column';
        const baseCol = this._formatColumnCode(colObj.surgeonBaseColumn2026 || 'Chưa cấu hình');
        const effectiveRankRaw = pcObj.confirmedClass
            || (pcObj.suggestedClass && pcObj.suggestedClass !== 'unknown_ambiguous' ? pcObj.suggestedClass : null)
            || (effSuggestedProc?.rankCode && effSuggestedProc.rankCode !== 'unclassified' ? effSuggestedProc.rankCode : null);
        let inlineColHtml = '';
        if (pcObj.confirmedClass) {
            const rankStr = this._formatRankCode(pcObj.confirmedClass);
            if (sysCheck === 'within_column' || sysCheck === 'approved_over_column_matched') {
                inlineColHtml = `<span class="sap-col-inline sap-col-inline--ok">${this._ico('✓')} <span>${Utils.escapeHtml(rankStr)} · Đúng cột (BS Cột ${Utils.escapeHtml(baseCol)})</span></span>`;
            } else if (sysCheck === 'over_column') {
                const isForbidden = urg === 'elective' || urg === 'elective_service' || Number(colObj.columnStepDelta || 9) > 1;
                inlineColHtml = `<span class="sap-col-inline ${isForbidden ? 'sap-col-inline--danger' : 'sap-col-inline--warn'}">${this._ico(isForbidden ? '⛔' : '⚠️')} <span>${Utils.escapeHtml(rankStr)} · Vượt cột (BS Cột ${Utils.escapeHtml(baseCol)})</span></span>`;
            } else if (sysCheck === 'robot_certification_required') {
                inlineColHtml = `<span class="sap-col-inline sap-col-inline--danger">${this._ico('⛔')} <span>Chưa có chứng nhận PTV Robot</span></span>`;
            } else {
                inlineColHtml = `<span class="sap-col-inline sap-col-inline--warn">${this._ico('⚠️')} <span>${Utils.escapeHtml(rankStr)} · BCN kiểm tra quyền mổ</span></span>`;
            }
        } else if (effectiveRankRaw) {
            const rankStr = this._formatRankCode(effectiveRankRaw);
            const rankMap = { 'PT-ĐB': 4, 'PT-DB': 4, 'PT-I': 3, 'PT-II': 2, 'PT-III': 1 };
            const colRank = ({ 'ĐB': 4, 'DB': 4, 'I': 3, '1': 3, 'II': 2, '2': 2, 'III': 1, '3': 1 })[colObj.surgeonBaseColumn2026 || ''] || 0;
            const previewWithin = colRank >= (rankMap[effectiveRankRaw] || 9);
            inlineColHtml = previewWithin
                ? `<span class="sap-col-inline sap-col-inline--ok">${this._ico('✨')} <span>Gợi ý ${Utils.escapeHtml(rankStr)} · Phù hợp BS Cột ${Utils.escapeHtml(baseCol)} (chờ xác nhận)</span></span>`
                : `<span class="sap-col-inline sap-col-inline--warn">${this._ico('⚠️')} <span>Gợi ý ${Utils.escapeHtml(rankStr)} · BS Cột ${Utils.escapeHtml(baseCol)} (chờ xác nhận)</span></span>`;
        } else {
            inlineColHtml = `<span class="sap-col-inline">${this._ico('📋')} <span>Chờ chọn kỹ thuật · BS Cột ${Utils.escapeHtml(baseCol)}</span></span>`;
        }

        const isExternalMain = s.mainSurgeon && !SAP_ATTENDING_IDS.has(Number(s.mainSurgeon)) && !SAP_TRAINEE_IDS.has(Number(s.mainSurgeon));
        const fieldCls = fid => `sap-field-block ${returnedSet.has(fid) ? 'sap-field--returned-highlight' : ''} ${this._highlightFieldId === fid ? 'sap-field--missing-focus' : ''}`;

        return `
        <section class="sap-section" id="sap-step-card-1" aria-label="Bước 1 Phân loại lâm sàng và danh mục phẫu thuật">
            <div class="sap-section-header">
                <h3 class="sap-section-title">Bước ① Phân loại & Xếp cột phẫu thuật</h3>
                ${stepMiss.length === 0 ? `<button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleStepExpand(${s.id}, 1)">Thu gọn ▴</button>` : `<span class="sap-step-nav-pill sap-step-nav-pill--todo">Còn ${stepMiss.length} mục</span>`}
            </div>

            ${suggestions.length > 0 ? `
            <div class="sap-step-suggest-box">
                <div class="sap-step-suggest-text">
                    <strong>${this._ico('✨')} Gợi ý tự động ở Bước ①:</strong> ${Utils.escapeHtml(suggestions.join(' · '))}
                </div>
                <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-confirm-step-1"
                    onclick="SurgeryApprovalPage.confirmStepSuggestions(${s.id}, 1)">
                    ${this._ico('✓')} <span>Xác nhận các gợi ý ở bước này</span>
                </button>
            </div>` : ''}

            <!-- Buồng bệnh POD -->
            <div class="${fieldCls('sap-f-ward-room')}" id="sap-f-ward-room">
                <div class="sap-field-label">Buồng bệnh điều trị <span class="sap-field-sub">(gắn nhóm POD phụ trách)</span></div>
                <div class="sap-chip-group">
                    ${SAP_WARD_ROOMS.map(rm => {
                        const sel = pa.wardRoom === rm;
                        const sugg = !pa.wardRoom && String(s.wardRoom || '') === rm;
                        const lbl = rm === 'unassigned' ? 'Chưa xếp phòng' : `P.${rm}`;
                        return `<button type="button" class="sap-chip ${sel ? 'sap-chip--selected' : (sugg ? 'sap-chip--suggested' : '')}" ${!canEdit ? 'disabled' : ''}
                            onclick="SurgeryApprovalPage.patchDraft(${s.id}, { podAssignment: { wardRoom: '${rm}' } })">
                            <span>${lbl}</span>
                            ${sugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                        </button>`;
                    }).join('')}
                </div>
            </div>

            ${isExternalMain ? `
            <div class="${fieldCls('sap-f-coord-attending')}" id="sap-f-coord-attending">
                <div class="sap-field-label">${this._ico('🤝')} BS chính Khoa PTĐTT phụ trách phối hợp <span class="sap-field-sub">(bắt buộc cho PTV ngoài khoa)</span></div>
                <div class="sap-chip-group">
                    ${Array.from(SAP_ATTENDING_IDS).map(aid => {
                        const sel = Number(s.coordinatingAttendingStaffId) === aid;
                        return `<button type="button" class="sap-chip ${sel ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                            onclick="SurgeryApprovalPage.patchDraft(${s.id}, { coordinatingAttendingStaffId: ${aid} })">${Utils.escapeHtml(Utils.getStaffName(aid) || `#${aid}`)}</button>`;
                    }).join('')}
                </div>
            </div>` : ''}

            <!-- Tính khẩn (QĐ3: Đợt 1 chỉ áp dụng Ca mổ chương trình có lịch) -->
            <div class="${fieldCls('sap-f-urgency')}" id="sap-f-urgency">
                <div class="sap-field-label">Tính chất ca mổ <span class="sap-field-sub">(Đợt 1: Ca mổ chương trình / Robot chương trình · Hạn trình 16:00 ngày N-2)</span></div>
                <div class="sap-chip-group">
                    <button type="button" class="sap-chip sap-chip--selected" disabled>Chương trình thường quy (Hạn 16:00 ngày N-2)</button>
                </div>
            </div>

            <!-- Nhóm bệnh lý -->
            <div class="${fieldCls('sap-f-pathology-group')}" id="sap-f-pathology-group">
                <div class="sap-field-label">Nhóm bệnh lý chuyên khoa</div>
                <div class="sap-chip-group">
                    ${SAP_PATHOLOGY_GROUPS.map(g => {
                        const isConf = pgConfirmed === g.value;
                        const isSugg = (!pgConfirmed || pgConfirmed === 'unknown') && pgSuggested === g.value;
                        return `<button type="button" class="sap-chip ${isConf ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '')}" ${!canEdit ? 'disabled' : ''}
                            onclick="SurgeryApprovalPage.selectPathologyGroup(${s.id}, '${g.value}')">
                            <span>${Utils.escapeHtml(g.label)}</span>
                            ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                        </button>`;
                    }).join('')}
                </div>
                ${pgConfirmed === 'other_confirmed' ? `
                <input type="text" class="sap-input" placeholder="Ghi rõ chẩn đoán / nhóm bệnh lý khác (tối thiểu 10 ký tự)..."
                    aria-label="Ghi rõ nhóm bệnh lý khác"
                    value="${Utils.escapeHtml(pgObj.otherPathologyNote || '')}" ${!canEdit ? 'disabled' : ''}
                    onchange="SurgeryApprovalPage.patchDraft(${s.id}, { clinicalClassification: { pathologyGroup: { confirmedValue: 'other_confirmed', otherPathologyNote: this.value } } })">` : ''}
            </div>

            <!-- Danh mục DVKT phẫu thuật BVBD (321 kỹ thuật) + "Ngoài Danh mục DVKT BVBD" (tách rõ proposedClass vs verifiedClass) -->
            <div class="${fieldCls('sap-f-catalog')}" id="sap-f-catalog">
                <div class="sap-field-label" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;">
                    <span>Kỹ thuật phẫu thuật (Danh mục DVKT phẫu thuật BVBD (321 kỹ thuật)) ${inlineColHtml}</span>
                    ${canEdit ? `
                    <button type="button" class="sap-chip ${(pcObj.isCustomOutsideCatalog || pcObj.isCustomProcedure) ? 'sap-chip--selected' : ''}"
                        id="sap-btn-toggle-custom-proc"
                        onclick="SurgeryApprovalPage.toggleCustomOutsideCatalog(${s.id})">
                        ${this._ico('✍️')} <span>Ngoài Danh mục DVKT BVBD</span>
                    </button>` : ''}
                </div>
                ${(s.approachType === 'robot' || s.surgeryType === 'robot') ? (() => {
                    const noticeHtml = (typeof SurgeryPage !== 'undefined' && SurgeryPage.renderRobotTwoLayerNoticeHtml) ? SurgeryPage.renderRobotTwoLayerNoticeHtml('approval') : '';
                    const robotProcs = catalogProcs.filter(p => p.approachGroup === 'robot');
                    const rDvkt = (typeof SurgeryPage !== 'undefined' && SurgeryPage.resolveRobotDvktForCase) ? SurgeryPage.resolveRobotDvktForCase(s) : null;
                    const effCode = pcObj.confirmedCatalogEntryId || rDvkt?.dvktEntryId || '';
                    return `${noticeHtml}
                    <div id="sap-robot-2layer-box" class="sap-std-2layer-box">
                        <div style="font-size:0.86rem;line-height:1.45;">
                            <strong>Kỹ thuật lâm sàng (Lịch mổ — giữ nguyên):</strong> ${Utils.escapeHtml(s.method || 'Chưa ghi phương pháp phẫu thuật')}
                        </div>
                        <div style="font-size:0.84rem;display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
                            <strong>Mã DVKT Robot BVBD:</strong>
                            ${(typeof SurgeryPage !== 'undefined' && SurgeryPage._renderRobotCardDvktBadgeHtml) ? SurgeryPage._renderRobotCardDvktBadgeHtml(s) : ''}
                            ${(rDvkt && rDvkt.dvktOfficialName) ? `<span>${Utils.escapeHtml(rDvkt.dvktOfficialName)} (<code class="sap-dvkt-code">${Utils.escapeHtml(rDvkt.dvktCode || '')}</code>)</span>` : ''}
                        </div>
                        ${(canEdit && robotProcs.length) ? `
                        <div>
                            <div class="sap-filter-sub-label" style="margin-bottom:4px;">Chọn nhanh 1 trong 8 mã Hinotori BVBD (cập nhật mã DVKT không làm đổi tên kỹ thuật lâm sàng):</div>
                            <div class="sap-chip-group">
                                ${robotProcs.map(rp => {
                                    const isSel = pcObj.confirmedCatalogEntryId === rp.id;
                                    const isSugg = !pcObj.confirmedCatalogEntryId && effCode === rp.id;
                                    return `<button type="button" class="sap-chip ${isSel ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '')}"
                                        onclick="SurgeryApprovalPage.selectCatalogEntry(${s.id}, '${rp.id}', '${rp.rankCode}')">
                                        <span><code class="sap-dvkt-code">${Utils.escapeHtml(rp.id)}</code> · ${Utils.escapeHtml(rp.name)} (${Utils.escapeHtml(rp.rankLabel)})</span>
                                    </button>`;
                                }).join('')}
                            </div>
                        </div>` : ''}
                    </div>`;
                })() : (s.approachType === 'mo' || s.approachType === 'noisoi') ? (() => {
                    const noticeHtml = (typeof SurgeryPage !== 'undefined' && SurgeryPage.renderStandardTwoLayerNoticeHtml)
                        ? SurgeryPage.renderStandardTwoLayerNoticeHtml('approval')
                        : '';
                    const eidRaw = String(s.dvktEntryId || '').trim();
                    const isOutside = eidRaw.toUpperCase() === 'OUTSIDE_CATALOG';
                    const matchedProc = (!isOutside && eidRaw) ? catalogProcs.find(p => p.id === eidRaw || p.catalogEntryId === eidRaw) : null;
                    const stdName = String(s.dvktOfficialName || matchedProc?.name || matchedProc?.officialName || '').trim();
                    const stdCls = String(s.procedureClass || matchedProc?.rankCode || matchedProc?.procedureClass || '').trim();
                    const outReason = String(s.dvktOutsideReason || '').trim();
                    const badgeHtml = isOutside
                        ? `<span class="surg-rbt-dvkt-pill is-pending">Ngoài danh mục · BCN duyệt sau</span>${outReason ? ` <span class="sap-outside-reason-note">Lý do: ${Utils.escapeHtml(outReason)}</span>` : ''}`
                        : (eidRaw && stdName)
                            ? `<span class="surg-rbt-dvkt-pill is-linked"><code class="sap-dvkt-code">${Utils.escapeHtml(eidRaw)}</code>${stdCls && stdCls !== 'unclassified' ? ` · ${Utils.escapeHtml(stdCls)}` : ''}</span> <span>${Utils.escapeHtml(stdName)}</span>`
                            : '<span class="surg-rbt-dvkt-pill is-pending">Chưa gắn từ Lịch mổ</span>';
                    return `${noticeHtml}
                    <div id="sap-std-2layer-box" class="sap-std-2layer-box">
                        <div style="font-size:0.86rem;line-height:1.45;">
                            <strong>Kỹ thuật lâm sàng (Lịch mổ — giữ nguyên):</strong> ${Utils.escapeHtml(s.method || 'Chưa ghi phương pháp phẫu thuật')}
                        </div>
                        <div style="font-size:0.84rem;display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
                            <strong>Mã DVKT BVBD (từ Lịch mổ):</strong> ${badgeHtml}
                        </div>
                    </div>`;
                })() : ''}

                ${(pcObj.isCustomOutsideCatalog || pcObj.isCustomProcedure) ? `
                <div class="sap-custom-proc-box">
                    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:13px;">
                        <strong>Kỹ thuật ngoài Danh mục DVKT BVBD (tự động lấy tên từ Lịch mổ)</strong>
                        ${pcObj.verifiedClass
                            ? `<span class="sap-col-inline sap-col-inline--ok">${this._ico('✓')} <span>BCN đã xác minh hạng: <strong>${Utils.escapeHtml(this._formatRankCode(pcObj.verifiedClass))}</strong></span></span>`
                            : `<span class="sap-col-inline sap-col-inline--warn">${this._ico('⏳')} <span>Hạng tự đề xuất — chờ BCN xác minh chính thức trước khi duyệt</span></span>`}
                    </div>
                    <input type="text" class="sap-input" placeholder="Tên kỹ thuật mổ dự kiến (5–240 ký tự)..."
                        aria-label="Tên kỹ thuật ngoài Danh mục DVKT BVBD"
                        value="${Utils.escapeHtml(pcObj.customProcedureName || s.method || '')}" ${!canEdit ? 'disabled' : ''}
                        onchange="SurgeryApprovalPage.patchDraft(${s.id}, { clinicalClassification: { procedureClass: { isCustomOutsideCatalog: true, customProcedureName: this.value } } })">
                    <div>
                        <div class="sap-filter-sub-label" style="margin-bottom:4px;">Lý do ngoài Danh mục DVKT BVBD (chạm 1 lần):</div>
                        <div class="sap-chip-group">
                            ${SAP_CUSTOM_REASON_CHIPS.map(rc => `
                            <button type="button" class="sap-chip ${pcObj.customReasonChip === rc.value ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.patchDraft(${s.id}, { clinicalClassification: { procedureClass: { isCustomOutsideCatalog: true, customProcedureName: ${JSON.stringify(pcObj.customProcedureName || s.method || '')}, customReasonChip: '${rc.value}' } } })">${Utils.escapeHtml(rc.label)}</button>`).join('')}
                        </div>
                        ${pcObj.customReasonChip === 'other' ? `
                        <input type="text" class="sap-input" style="margin-top:6px;" placeholder="Ghi rõ lý do khác (≥ 5 ký tự)..."
                            value="${Utils.escapeHtml(pcObj.customReasonNote || '')}" ${!canEdit ? 'disabled' : ''}
                            onchange="SurgeryApprovalPage.patchDraft(${s.id}, { clinicalClassification: { procedureClass: { isCustomOutsideCatalog: true, customReasonNote: this.value } } })">` : ''}
                    </div>
                    <div>
                        <div class="sap-filter-sub-label" style="margin-bottom:4px;">Hạng phẫu thuật tự đề xuất (<code>proposedClass</code> — không thay thế xác minh của BCN):</div>
                        <div class="sap-chip-group">
                            ${SAP_PROPOSED_CLASS_CHIPS.map(rk => `
                            <button type="button" class="sap-chip ${pcObj.proposedClass === rk.value ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.patchDraft(${s.id}, { clinicalClassification: { procedureClass: { isCustomOutsideCatalog: true, customProcedureName: ${JSON.stringify(pcObj.customProcedureName || s.method || '')}, proposedClass: '${rk.value}' } } })">${Utils.escapeHtml(rk.label)}</button>`).join('')}
                        </div>
                    </div>
                </div>` : `
                ${pcObj.confirmedCatalogEntryId && selectedProc ? `
                <div style="font-size:13.5px;padding:8px 12px;border-radius:8px;background:var(--brand-soft);border:1px solid var(--border-default);color:var(--text-heading);">
                    <strong>Đã chọn:</strong> [${Utils.escapeHtml(selectedProc.rankLabel)}] ${Utils.escapeHtml(selectedProc.name)}
                </div>` : ''}

                ${canEdit && topProcs.length > 0 ? `
                <div class="sap-frequent-procs">
                    <span class="sap-filter-sub-label">${this._ico('⭐')} Hay dùng (90 ngày gần đây của BS mổ chính):</span>
                    <div class="sap-chip-group">
                        ${topProcs.map(p => {
                            const isConf = pcObj.confirmedCatalogEntryId === p.id;
                            const isSugg = !pcObj.confirmedCatalogEntryId && effSuggestedProc?.id === p.id;
                            return `<button type="button" class="sap-chip ${isConf ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '')}"
                                onclick="SurgeryApprovalPage.selectCatalogEntry(${s.id}, '${p.id}', '${p.rankCode}')">
                                <span>[${Utils.escapeHtml(p.rankLabel)}] ${Utils.escapeHtml(p.name)}</span>
                                ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                </div>` : ''}

                ${canEdit ? `
                <div class="sap-catalog-search-row">
                    <input id="sap-catalog-search-input" type="search" class="sap-input"
                        placeholder="Gõ từ khóa (có/không dấu) hoặc chạm để cuộn chọn trong ${catalogProcs.length || 321} kỹ thuật..."
                        aria-label="Tìm kiếm hoặc cuộn chọn trong danh mục ${catalogProcs.length || 321} phẫu thuật"
                        value="${Utils.escapeHtml(this._catalogQuery)}"
                        onfocus="SurgeryApprovalPage.openCatalogBrowser(${s.id}, true)"
                        oninput="SurgeryApprovalPage.onCatalogSearchInput(${s.id}, this.value)">
                    <button type="button" class="sap-btn ${this._catalogBrowseOpen ? 'sap-btn--primary' : ''}"
                        id="sap-btn-toggle-catalog-browse"
                        aria-expanded="${Boolean(this._catalogBrowseOpen)}"
                        onclick="SurgeryApprovalPage.toggleCatalogBrowser(${s.id})">
                        ${this._ico('📋')} <span id="sap-btn-toggle-catalog-label">${this._catalogBrowseOpen ? 'Thu gọn danh sách ▴' : `Danh sách ${catalogProcs.length || 321} kỹ thuật ▾`}</span>
                    </button>
                </div>
                <div id="sap-catalog-results-box">
                    ${this._renderCatalogBrowserBoxHtml(s)}
                </div>` : ''}

                ${pcObj.confirmedClass === 'unclassified' ? `
                <input type="text" class="sap-input" placeholder="Ghi chú thuyết minh chuyên môn cho kỹ thuật không phân loại (tối thiểu 5 ký tự)..."
                    aria-label="Thuyết minh kỹ thuật không phân loại"
                    value="${Utils.escapeHtml(pcObj.unclassifiedNote || '')}" ${!canEdit ? 'disabled' : ''}
                    onchange="SurgeryApprovalPage.patchDraft(${s.id}, { clinicalClassification: { procedureClass: { unclassifiedNote: this.value } } })">` : ''}`}

                ${sysCheck === 'over_column' ? `
                <div class="sap-alert sap-alert--danger">
                    <strong>Theo QĐ 1073/QĐ-BVBD & Bảng xếp cột BS 2026:</strong> Mổ chương trình phải đúng cột phẫu thuật (BS Cột <strong>${Utils.escapeHtml(baseCol)}</strong> chỉ mổ từ loại tương ứng trở xuống, không mổ hạng <strong>${Utils.escapeHtml(this._formatRankCode(pcObj.verifiedClass || pcObj.confirmedClass || pcObj.proposedClass || pcObj.suggestedClass))}</strong>). Vui lòng phân công lại BS mổ chính đúng cột trên Lịch mổ tuần.
                </div>` : ''}
            </div>
        </section>`;
    },

    // ── BƯỚC 2.2 & 2.6 (v5): Step ② Lâm sàng (Cụm 2A Tiền sử C-04/08/09/10 + Cụm 2B Kế hoạch C-05/06/07 + Module B1–B4, Zero <select>) ──
    _renderStep2Html(s, actor, canEdit, stepMiss, returnedSet) {
        const cc = s.clinicalClassification || {};
        const pgVal = cc.pathologyGroup?.confirmedValue || cc.pathologyGroup?.suggestedValue || '';
        const chips = s.clinicalChips || {};
        const comorb = chips.comorbidities || { confirmed: false, values: [] };
        const sh = chips.surgicalHistory || { confirmed: false, status: null, categories: [], abdominalScarType: 'not_applicable', detailNote: '' };
        const al = chips.allergyHistory || { confirmed: false, status: null, allergenGroups: [], reactionSeverity: null, allergenDetail: '' };
        const soc = chips.socialHabits || { confirmed: false, alcoholUse: null, smoking: { status: null, packYears: null, packYearsUnknown: false }, substanceAbuse: { status: null, substanceNote: '' } };
        const smk = soc.smoking || {};
        const sub = soc.substanceAbuse || {};
        const anti = chips.antithromboticPlan || { confirmed: false, mode: null };
        const bd = chips.bloodAndDevices || { confirmed: false, values: [] };
        const stoma = chips.stomaPlan || { confirmed: false, value: null };
        const step2FieldIds = [
            'sap-f-comorbidities', 'sap-f-surgical-history', 'sap-f-allergy-history', 'sap-f-social-habits',
            'sap-f-high-risk-plan', 'sap-f-antithrombotic', 'sap-f-blood-devices', 'sap-f-stoma', 'sap-f-context-module'
        ];
        const hasReturnedInStep2 = step2FieldIds.some(id => returnedSet.has(id));
        const hasHighlightInStep2 = step2FieldIds.includes(this._highlightFieldId);

        const isAutoCollapsed = stepMiss.length === 0 && !hasReturnedInStep2 && !hasHighlightInStep2 && this._expandedSteps[2] !== true;
        if (isAutoCollapsed) {
            const cSummary = (comorb.values || []).includes('none') ? 'Nội khoa (-)' : `${(comorb.values || []).length} bệnh nền`;
            const alSummary = al.status === 'present' ? `Dị ứng (+${al.allergenDetail ? `: ${al.allergenDetail}` : ''})` : 'Dị ứng (-)';
            const aSummary = anti.mode === 'none_confirmed' ? 'Không kháng đông' : (SAP_ANTITHROMBOTIC_MODES.find(m => m.value === anti.mode)?.label || '');
            const sSummary = SAP_STOMA_PLANS.find(p => p.value === stoma.value)?.label || '';
            return `
            <button type="button" id="sap-step-card-2" class="sap-step-collapsed-bar" onclick="SurgeryApprovalPage.toggleStepExpand(${s.id}, 2)">
                <span>${this._ico('✓')} Bước ② Tiền sử & Lâm sàng: ${Utils.escapeHtml([cSummary, alSummary, aSummary, sSummary].filter(Boolean).join(' · '))}</span>
                <span>Mở sửa ▾</span>
            </button>`;
        }

        const suggestions = canEdit ? this._buildStepSuggestions(s, 2) : [];
        const eff2 = this._getEffectiveStep2Suggestions(s);
        const fieldCls = fid => `sap-field-block ${returnedSet.has(fid) ? 'sap-field--returned-highlight' : ''} ${this._highlightFieldId === fid ? 'sap-field--missing-focus' : ''}`;

        const hasNonNoneComorb = comorb.confirmed && (comorb.values || []).some(v => v !== 'none');
        const shCats = Array.isArray(sh.categories) ? sh.categories : [];
        const shNeedsScar = sh.status === 'present' && (shCats.includes('prior_colorectal_stoma') || shCats.includes('prior_abdominal_pelvic'));
        const shNeedsDetail = sh.status === 'present' && (shCats.includes('prior_extra_abdominal') || shCats.includes('prior_anesthesia_or_transfusion_event'));
        const shLapOpenScarWarn = sh.status === 'present' && sh.abdominalScarType === 'open_laparotomy_scar' && ['noisoi', 'robot'].includes(s.approachType);

        const alGrps = Array.isArray(al.allergenGroups) ? al.allergenGroups : [];
        const alDetailRequired = al.status === 'present' && (alGrps.includes('drug') || al.reactionSeverity === 'severe_anaphylaxis');

        const isHighRiskHistory = this._hasHighRiskPreopHistory(chips);
        const ck03PlanNote = s.preopChecklist?.['CK-03']?.clinicalPlanNote || '';

        return `
        <section class="sap-section" id="sap-step-card-2" aria-label="Bước 2 Tiền sử người bệnh, kế hoạch chu phẫu và đặc thù bệnh lý">
            <div class="sap-section-header">
                <h3 class="sap-section-title">Bước ② Tiền sử người bệnh, Kháng đông & Đặc thù bệnh lý</h3>
                ${stepMiss.length === 0 ? `<button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleStepExpand(${s.id}, 2)">Thu gọn ▴</button>` : `<span class="sap-step-nav-pill sap-step-nav-pill--todo">Còn ${stepMiss.length} mục</span>`}
            </div>

            ${suggestions.length > 0 ? `
            <div class="sap-step-suggest-box">
                <div class="sap-step-suggest-text">
                    <strong>${this._ico('✨')} Gợi ý tự động ở Bước ②:</strong> ${Utils.escapeHtml(suggestions.join(' · '))}
                </div>
                <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-confirm-step-2"
                    onclick="SurgeryApprovalPage.confirmStepSuggestions(${s.id}, 2)">
                    ${this._ico('✓')} <span>Xác nhận các gợi ý ở bước này</span>
                </button>
            </div>` : ''}

            <!-- CỤM 2A: TIỀN SỬ NGƯỜI BỆNH (THEO PHIẾU KHÁM TIỀN MÊ BVBD) -->
            <div class="sap-step2-cluster" aria-label="Cụm 2A Tiền sử người bệnh theo Phiếu khám tiền mê BVBD">
                <div class="sap-step2-cluster-header">
                    <span class="sap-step2-cluster-badge">Cụm 2A</span>
                    <span class="sap-step2-cluster-title">Tiền sử người bệnh (theo Phiếu khám tiền mê BVBD)</span>
                </div>

                <!-- C-04: Tiền sử nội khoa (13 bệnh lý chọn lọc, đã lược bỏ Covid 19) -->
                <div class="${fieldCls('sap-f-comorbidities')}" id="sap-f-comorbidities">
                    <div class="sap-field-label">Tiền sử nội khoa <span class="sap-field-sub">(chọn nhiều; "Chưa ghi nhận" loại trừ các chip khác)</span></div>
                    <div class="sap-chip-group">
                        ${SAP_COMORBIDITIES.map(c => {
                            const legacyHit = (c.value === 'ischemic_heart_cad' && (comorb.values || []).includes('cad_stent'))
                                || (c.value === 'valvular_heart_hf' && (comorb.values || []).includes('afib_hf'));
                            const hasConf = comorb.confirmed && ((comorb.values || []).includes(c.value) || legacyHit);
                            const hasSugg = !comorb.confirmed && (eff2.comorbValues || []).includes(c.value);
                            const cls = hasConf ? 'sap-chip--selected' : (hasSugg ? 'sap-chip--suggested' : '');
                            return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.toggleMultiChip(${s.id}, 'comorbidities', '${c.value}', ${Boolean(c.exclusive)})">
                                <span>${Utils.escapeHtml(c.label)}</span>
                                ${hasSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                    ${(comorb.values || []).includes('other') ? `
                    <input type="text" class="sap-input" placeholder="Ghi rõ tên bệnh nền nội khoa khác (tối thiểu 3 ký tự)..."
                        aria-label="Ghi rõ bệnh nền nội khoa khác"
                        value="${Utils.escapeHtml(comorb.otherComorbidityNote || '')}" ${!canEdit ? 'disabled' : ''}
                        onchange="SurgeryApprovalPage.updateComorbidityNote(${s.id}, 'otherComorbidityNote', this.value)">` : ''}
                    ${hasNonNoneComorb ? `
                    <input type="text" class="sap-input" placeholder="Tình trạng điều trị nội khoa hiện tại (tùy chọn, VD: Amlodipin 5mg, Insulin nền — tối đa 240 ký tự)..."
                        aria-label="Tình trạng điều trị nội khoa hiện tại"
                        maxlength="240"
                        value="${Utils.escapeHtml(comorb.medicalTreatmentNote || '')}" ${!canEdit ? 'disabled' : ''}
                        onchange="SurgeryApprovalPage.updateComorbidityNote(${s.id}, 'medicalTreatmentNote', this.value)">` : ''}
                </div>

                <!-- C-08: Tiền sử ngoại khoa / vô cảm -->
                <div class="${fieldCls('sap-f-surgical-history')}" id="sap-f-surgical-history">
                    <div class="sap-field-label">Tiền sử ngoại khoa / vô cảm <span class="sap-field-sub">(mổ cũ, sẹo ổ bụng & tai biến GMHS/truyền máu)</span></div>
                    <div class="sap-chip-group">
                        ${SAP_SURGICAL_HISTORY_STATUS.map(opt => {
                            const isConf = sh.confirmed && sh.status === opt.value;
                            const isSugg = !sh.confirmed && eff2.shStatus === opt.value;
                            const cls = isConf ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                            return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.selectSurgicalHistoryStatus(${s.id}, '${opt.value}')">
                                <span>${Utils.escapeHtml(opt.label)}</span>
                                ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                    ${sh.status === 'present' ? `
                    <div class="sap-filter-sub-label">Phân nhóm phẫu thuật / sự cố cũ (chọn ≥ 1):</div>
                    <div class="sap-chip-group">
                        ${SAP_SURGICAL_CATEGORIES.map(cat => {
                            const isSel = shCats.includes(cat.value);
                            const isSugg = !sh.confirmed && (eff2.shCategories || []).includes(cat.value);
                            const cls = isSel ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                            return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.toggleSurgicalCategory(${s.id}, '${cat.value}')">
                                <span>${Utils.escapeHtml(cat.label)}</span>
                                ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                    ${shNeedsScar ? `
                    <div class="sap-filter-sub-label">Loại sẹo mổ bụng cũ (bắt buộc khi có mổ ổ bụng / đại trực tràng cũ):</div>
                    <div class="sap-chip-group">
                        ${SAP_ABDOMINAL_SCAR_TYPES.map(sc => `
                        <button type="button" class="sap-chip ${sh.abdominalScarType === sc.value ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                            onclick="SurgeryApprovalPage.selectAbdominalScarType(${s.id}, '${sc.value}')">
                            <span>${Utils.escapeHtml(sc.label)}</span>
                        </button>`).join('')}
                    </div>` : ''}
                    ${shLapOpenScarWarn ? `
                    <div class="sap-alert sap-alert--warning" style="margin-top:4px;">
                        ${this._ico('🩹')} <strong>Lưu ý ngoại khoa:</strong> Ca dự kiến phẫu thuật <strong>${s.approachType === 'robot' ? 'Robot' : 'Nội soi'}</strong> trên nền <strong>sẹo mổ mở cũ</strong> — lưu ý vị trí đặt trocar đầu tiên (Hasson / Palmer) và tiên lượng gỡ dính.
                    </div>` : ''}
                    <input type="text" class="sap-input"
                        placeholder="${shNeedsDetail ? 'Ghi rõ phẫu thuật ngoài ổ bụng hoặc tai biến GMHS / truyền máu trước đây (bắt buộc, ≥ 3 ký tự)...' : 'Ghi chú ngắn tên phẫu thuật cũ / năm mổ (tùy chọn, VD: Cắt túi mật NS 2021)...'}"
                        aria-label="Chi tiết tiền sử ngoại khoa hoặc vô cảm"
                        maxlength="200"
                        value="${Utils.escapeHtml(sh.detailNote || '')}" ${!canEdit ? 'disabled' : ''}
                        onchange="SurgeryApprovalPage.updateSurgicalHistoryDetail(${s.id}, this.value)">` : ''}
                </div>

                <!-- C-09: Tiền sử dị ứng -->
                <div class="${fieldCls('sap-f-allergy-history')}" id="sap-f-allergy-history">
                    <div class="sap-field-label">Tiền sử dị ứng <span class="sap-field-sub">(Thuốc / Phản vệ bắt buộc ghi rõ tên tác nhân)</span></div>
                    <div class="sap-chip-group">
                        ${SAP_ALLERGY_STATUS.map(opt => {
                            const isConf = al.confirmed && al.status === opt.value;
                            const isSugg = !al.confirmed && eff2.alStatus === opt.value;
                            const cls = isConf ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                            return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.selectAllergyStatus(${s.id}, '${opt.value}')">
                                <span>${Utils.escapeHtml(opt.label)}</span>
                                ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                    ${al.status === 'present' ? `
                    <div class="sap-filter-sub-label">Nhóm dị nguyên (chọn ≥ 1):</div>
                    <div class="sap-chip-group">
                        ${SAP_ALLERGY_GROUPS.map(grp => `
                        <button type="button" class="sap-chip ${alGrps.includes(grp.value) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                            onclick="SurgeryApprovalPage.toggleAllergyGroup(${s.id}, '${grp.value}')">
                            <span>${Utils.escapeHtml(grp.label)}</span>
                        </button>`).join('')}
                    </div>
                    <div class="sap-filter-sub-label">Mức độ phản ứng từng xảy ra:</div>
                    <div class="sap-chip-group">
                        ${SAP_ALLERGY_SEVERITIES.map(sev => `
                        <button type="button" class="sap-chip ${al.reactionSeverity === sev.value ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                            onclick="SurgeryApprovalPage.selectAllergySeverity(${s.id}, '${sev.value}')">
                            <span>${Utils.escapeHtml(sev.label)}</span>
                        </button>`).join('')}
                    </div>
                    <input type="text" class="sap-input"
                        placeholder="${alDetailRequired ? 'BẮT BUỘC ghi rõ tên thuốc / kháng sinh / tác nhân gây dị ứng hoặc phản vệ (≥ 2 ký tự)...' : 'Ghi tên thức ăn / tác nhân dị ứng cụ thể (tùy chọn)...'}"
                        aria-label="Tên thuốc hoặc tác nhân dị ứng cụ thể"
                        maxlength="160"
                        value="${Utils.escapeHtml(al.allergenDetail || '')}" ${!canEdit ? 'disabled' : ''}
                        onchange="SurgeryApprovalPage.updateAllergyDetail(${s.id}, this.value)">` : ''}
                </div>

                <!-- C-10: Thói quen sinh hoạt (Rượu bia · Hút thuốc lá gói/năm · Chất gây nghiện) -->
                <div class="${fieldCls('sap-f-social-habits')}" id="sap-f-social-habits">
                    <div class="sap-field-label">Thói quen sinh hoạt <span class="sap-field-sub">(Rượu bia · Hút thuốc lá gói/năm · Chất gây nghiện)</span></div>
                    <div class="sap-habit-grid">
                        <div class="sap-habit-row">
                            <span class="sap-habit-row-label">Rượu bia:</span>
                            <div class="sap-chip-group">
                                ${SAP_ALCOHOL_OPTIONS.map(opt => {
                                    const isConf = soc.confirmed && soc.alcoholUse === opt.value;
                                    const isSelDraft = !soc.confirmed && soc.alcoholUse === opt.value;
                                    const isSugg = !soc.confirmed && !soc.alcoholUse && eff2.socHabits?.alcoholUse === opt.value;
                                    const cls = (isConf || isSelDraft) ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                                    return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                        onclick="SurgeryApprovalPage.updateSocialHabits(${s.id}, { alcoholUse: '${opt.value}' })">
                                        <span>${Utils.escapeHtml(opt.label)}</span>
                                        ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                                    </button>`;
                                }).join('')}
                            </div>
                        </div>

                        <div class="sap-habit-row">
                            <span class="sap-habit-row-label">Hút thuốc lá:</span>
                            <div class="sap-chip-group">
                                ${SAP_SMOKING_OPTIONS.map(opt => {
                                    const isConf = soc.confirmed && smk.status === opt.value;
                                    const isSelDraft = !soc.confirmed && smk.status === opt.value;
                                    const isSugg = !soc.confirmed && !smk.status && eff2.socHabits?.smoking?.status === opt.value;
                                    const cls = (isConf || isSelDraft) ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                                    return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                        onclick="SurgeryApprovalPage.updateSocialHabits(${s.id}, { smoking: { status: '${opt.value}' } })">
                                        <span>${Utils.escapeHtml(opt.label)}</span>
                                        ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                                    </button>`;
                                }).join('')}
                            </div>
                        </div>

                        ${['current', 'former'].includes(smk.status) ? `
                        <div class="sap-packyears-wrap" role="group" aria-label="Định lượng hút thuốc lá gói trên năm">
                            <span class="sap-filter-sub-label">Định lượng gói/năm:</span>
                            <div class="sap-chip-group">
                                ${SAP_PACK_YEAR_PRESETS.map(n => `
                                <button type="button" class="sap-chip ${!smk.packYearsUnknown && Number(smk.packYears) === n ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                                    onclick="SurgeryApprovalPage.selectPackYearPreset(${s.id}, ${n})">
                                    <span>${n} gói/năm</span>
                                </button>`).join('')}
                                <input type="text" inputmode="decimal" class="sap-input sap-packyears-input"
                                    placeholder="Số gói/năm..."
                                    aria-label="Nhập số gói trên năm"
                                    value="${!smk.packYearsUnknown && smk.packYears !== null && smk.packYears !== undefined ? Utils.escapeHtml(String(smk.packYears)) : ''}"
                                    ${!canEdit ? 'disabled' : ''}
                                    onchange="SurgeryApprovalPage.updatePackYearsInput(${s.id}, this.value)">
                                <button type="button" class="sap-chip ${smk.packYearsUnknown ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                                    onclick="SurgeryApprovalPage.togglePackYearsUnknown(${s.id})">
                                    <span>Chưa rõ số gói/năm</span>
                                </button>
                            </div>
                        </div>` : ''}

                        <div class="sap-habit-row">
                            <span class="sap-habit-row-label">Chất gây nghiện:</span>
                            <div class="sap-chip-group">
                                ${SAP_SUBSTANCE_OPTIONS.map(opt => {
                                    const isConf = soc.confirmed && sub.status === opt.value;
                                    const isSelDraft = !soc.confirmed && sub.status === opt.value;
                                    const isSugg = !soc.confirmed && !sub.status && eff2.socHabits?.substanceAbuse?.status === opt.value;
                                    const cls = (isConf || isSelDraft) ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                                    return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                        onclick="SurgeryApprovalPage.updateSocialHabits(${s.id}, { substanceAbuse: { status: '${opt.value}' } })">
                                        <span>${Utils.escapeHtml(opt.label)}</span>
                                        ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                                    </button>`;
                                }).join('')}
                            </div>
                        </div>

                        ${sub.status === 'yes' ? `
                        <input type="text" class="sap-input"
                            placeholder="Bắt buộc ghi rõ loại chất gây nghiện & tình trạng hiện tại (ngưng / đang điều trị Methadone / nguy cơ hội chứng cai)..."
                            aria-label="Chi tiết lạm dụng chất gây nghiện"
                            maxlength="160"
                            value="${Utils.escapeHtml(sub.substanceNote || '')}" ${!canEdit ? 'disabled' : ''}
                            onchange="SurgeryApprovalPage.updateSocialHabits(${s.id}, { substanceAbuse: { status: 'yes', substanceNote: this.value } })">` : ''}
                    </div>
                </div>

                ${isHighRiskHistory ? `
                <div class="${fieldCls('sap-f-high-risk-plan')} sap-high-risk-plan-box" id="sap-f-high-risk-plan">
                    <div class="sap-field-label">${this._ico('⚠️')} Kế hoạch phối hợp GMHS / dự phòng tiền phẫu bắt buộc <span class="sap-field-sub">(do có tiền sử nguy cơ cao)</span></div>
                    <input type="text" class="sap-input"
                        placeholder="Ghi rõ phương án dự phòng phản vệ / thay kháng sinh / dự phòng hội chứng cai / xử trí kháng đông với BS Gây mê hồi sức..."
                        aria-label="Kế hoạch dự phòng tiền phẫu cho tiền sử nguy cơ cao"
                        value="${Utils.escapeHtml(ck03PlanNote)}" ${!canEdit ? 'disabled' : ''}
                        onchange="SurgeryApprovalPage.setHighRiskHistoryPlan(${s.id}, this.value)">
                </div>` : ''}
            </div>

            <!-- CỤM 2B: KẾ HOẠCH CHU PHẪU NGOẠI KHOA & ĐẶC THÙ BỆNH LÝ -->
            <div class="sap-step2-cluster" aria-label="Cụm 2B Kế hoạch chu phẫu ngoại khoa và đặc thù bệnh lý">
                <div class="sap-step2-cluster-header">
                    <span class="sap-step2-cluster-badge">Cụm 2B</span>
                    <span class="sap-step2-cluster-title">Kế hoạch chu phẫu ngoại khoa & Đặc thù bệnh lý</span>
                </div>

                <!-- Thuốc chống huyết khối -->
                <div class="${fieldCls('sap-f-antithrombotic')}" id="sap-f-antithrombotic">
                    <div class="sap-field-label">Thuốc chống huyết khối (Kháng đông / Kháng kết tập tiểu cầu)</div>
                    <div class="sap-chip-group">
                        ${SAP_ANTITHROMBOTIC_MODES.filter(m => !m.shelved).map(m => {
                            const isConf = anti.confirmed && anti.mode === m.value;
                            const isSugg = !anti.confirmed && eff2.antiMode === m.value;
                            const cls = isConf ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                            return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.selectAntithromboticMode(${s.id}, '${m.value}')">
                                <span>${Utils.escapeHtml(m.label)}</span>
                                ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                    ${anti.mode && anti.mode !== 'none_confirmed' ? `
                    <div class="sap-canary-grid" style="margin-top:6px;">
                        <input type="text" class="sap-input" placeholder="Tên thuốc (Aspirin, Clopidogrel, Rivaroxaban...)"
                            aria-label="Tên thuốc chống huyết khối"
                            value="${Utils.escapeHtml(anti.drugName || '')}" ${!canEdit ? 'disabled' : ''}
                            onchange="SurgeryApprovalPage.updateAntithromboticDetail(${s.id}, 'drugName', this.value)">
                        <input type="text" class="sap-input" placeholder="Liều cuối cùng (ngày/giờ)"
                            aria-label="Thời điểm liều cuối cùng"
                            value="${Utils.escapeHtml(anti.lastDoseAt || '')}" ${!canEdit ? 'disabled' : ''}
                            onchange="SurgeryApprovalPage.updateAntithromboticDetail(${s.id}, 'lastDoseAt', this.value)">
                        ${anti.mode === 'bridging_per_plan' ? `
                        <input type="text" class="sap-input" placeholder="Thuốc bắc cầu (Enoxaparin / Heparin...)"
                            aria-label="Thuốc bắc cầu"
                            value="${Utils.escapeHtml(anti.bridgingAgent || '')}" ${!canEdit ? 'disabled' : ''}
                            onchange="SurgeryApprovalPage.updateAntithromboticDetail(${s.id}, 'bridgingAgent', this.value)">` : ''}
                        <input type="text" class="sap-input" placeholder="Chuyên khoa / Bác sĩ hội chẩn duyệt"
                            aria-label="Chuyên khoa hoặc bác sĩ duyệt"
                            value="${Utils.escapeHtml(anti.approvingSpecialtyOrDoctor || '')}" ${!canEdit ? 'disabled' : ''}
                            onchange="SurgeryApprovalPage.updateAntithromboticDetail(${s.id}, 'approvingSpecialtyOrDoctor', this.value)">
                        <input type="text" class="sap-input" placeholder="Ghi chú kế hoạch cầm máu / khởi động lại sau mổ"
                            aria-label="Kế hoạch cầm máu"
                            value="${Utils.escapeHtml(anti.planReferenceNote || '')}" ${!canEdit ? 'disabled' : ''}
                            onchange="SurgeryApprovalPage.updateAntithromboticDetail(${s.id}, 'planReferenceNote', this.value)">
                    </div>` : ''}
                </div>

                <!-- Dự trù máu & thiết bị -->
                <div class="${fieldCls('sap-f-blood-devices')}" id="sap-f-blood-devices">
                    <div class="sap-field-label">Dự trù máu & Thiết bị đặc thù</div>
                    <div class="sap-chip-group">
                        ${SAP_BLOOD_DEVICES.filter(d => !(s.approachType === 'robot' && d.value === 'basic_instruments_only')).map(d => {
                            const hasConf = bd.confirmed && (bd.values || []).includes(d.value);
                            const hasSugg = !bd.confirmed && (eff2.bdValues || []).includes(d.value);
                            const cls = hasConf ? 'sap-chip--selected' : (hasSugg ? 'sap-chip--suggested' : '');
                            return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.toggleMultiChip(${s.id}, 'bloodAndDevices', '${d.value}', ${Boolean(d.exclusive)})">
                                <span>${Utils.escapeHtml(d.label)}</span>
                                ${hasSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                </div>

                <!-- Kế hoạch HMNT -->
                <div class="${fieldCls('sap-f-stoma')}" id="sap-f-stoma">
                    <div class="sap-field-label">Kế hoạch Hậu môn nhân tạo (HMNT)</div>
                    <div class="sap-chip-group">
                        ${SAP_STOMA_PLANS.map(p => {
                            const isConf = stoma.confirmed && stoma.value === p.value;
                            const isSugg = !stoma.confirmed && eff2.stomaValue === p.value;
                            const cls = isConf ? 'sap-chip--selected' : (isSugg ? 'sap-chip--suggested' : '');
                            return `<button type="button" class="sap-chip ${cls}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.patchChipWithSync(${s.id}, { stomaPlan: { confirmed: true, value: '${p.value}' } })">
                                <span>${Utils.escapeHtml(p.label)}</span>
                                ${isSugg ? '<span class="sap-chip-hint">Gợi ý</span>' : ''}
                            </button>`;
                        }).join('')}
                    </div>
                </div>

                <!-- Đúng 1 Module chuyên biệt theo nhóm bệnh (ẩn hoàn toàn các module không liên quan) -->
                ${this._renderActiveContextModuleHtml(s, pgVal, stoma.value, canEdit, fieldCls('sap-f-context-module'))}
            </div>
        </section>`;
    },

    _renderActiveContextModuleHtml(s, pgVal, stomaVal, canEdit, wrapperClass) {
        const ctx = s.clinicalChips?.contextChips || {};

        if (pgVal === 'benign_anorectal') {
            const b1 = ctx.fistulaContext || {};
            return `
            <div class="${wrapperClass}" id="sap-f-context-module">
                <div class="sap-field-label">${this._ico('🔍')} Đánh giá chuyên sâu Hậu môn – Trực tràng lành tính</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'not_fistula', l: 'Không phải rò HM (Trĩ / Nứt kẽ / Áp-xe...)' },
                        { v: 'simple_fistula', l: 'Rò hậu môn đơn giản' },
                        { v: 'complex_or_recurrent_fistula', l: 'Rò hậu môn phức tạp / tái phát' }
                    ].map(o => `<button type="button" class="sap-chip ${b1.fistulaClassification === o.v ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'fistulaContext', { fistulaClassification: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
                ${['simple_fistula', 'complex_or_recurrent_fistula'].includes(b1.fistulaClassification) ? `
                <div class="sap-chip-group" style="margin-top:6px;">
                    ${[
                        { v: 'mri_fistula_done', syn: ['pelvic_mri_done'], l: 'Đã chụp MRI đường rò' },
                        { v: 'endoanal_us_done', syn: [], l: 'Đã siêu âm lòng trực tràng' },
                        { v: 'not_indicated_simple', syn: [], l: 'Không chỉ định MRI (rò thấp/đơn giản)' },
                        { v: 'other_note', syn: [], l: 'Hình ảnh khác' }
                    ].map(o => `<button type="button" class="sap-chip ${(b1.fistulaImaging === o.v || o.syn.includes(b1.fistulaImaging)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'fistulaContext', { fistulaImaging: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
                ${b1.fistulaClassification === 'complex_or_recurrent_fistula' && b1.fistulaImaging === 'not_indicated_simple' ? `
                <input type="text" class="sap-input" placeholder="Ghi rõ lý do rò phức tạp chưa chụp MRI..."
                    aria-label="Lý do rò phức tạp chưa chụp MRI"
                    value="${Utils.escapeHtml(b1.missingMriReason || '')}" ${!canEdit ? 'disabled' : ''}
                    onchange="SurgeryApprovalPage.updateContextField(${s.id}, 'fistulaContext', { missingMriReason: this.value })">` : ''}` : ''}
            </div>`;
        }

        if (pgVal === 'benign_colorectal_abdominal' || stomaVal === 'stoma_closure') {
            const b2 = ctx.benignAbdominalContext || {};
            return `
            <div class="${wrapperClass}" id="sap-f-context-module">
                <div class="sap-field-label">${this._ico('🔍')} Đánh giá Lành tính Đại trực tràng – Ổ bụng / Đóng HMNT</div>
                ${pgVal === 'benign_colorectal_abdominal' ? `
                <div class="sap-filter-sub-label">Phân nhóm bệnh lý:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'stoma_closure', syn: ['stoma_management', 'stoma_closure_reversal'], l: 'Quản lý / Đóng hậu môn nhân tạo' },
                        { v: 'diverticular_or_ibd', syn: ['diverticulitis_appendicitis', 'diverticular_ibd_volvulus'], l: 'Túi thừa / Viêm ruột / Ruột thừa' },
                        { v: 'rectal_prolapse_pelvic_floor', syn: ['rectal_prolapse'], l: 'Sa trực tràng / Sàn chậu' },
                        { v: 'benign_stricture_fistula', syn: [], l: 'Hẹp / Rò đại trực tràng lành tính' },
                        { v: 'other_benign_abdominal', syn: ['benign_polyposis_other'], l: 'Lành tính ổ bụng khác' }
                    ].map(o => `<button type="button" class="sap-chip ${(b2.subType === o.v || o.syn.includes(b2.subType)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'benignAbdominalContext', { subType: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
                <div class="sap-filter-sub-label">Chuẩn bị đại tràng:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'full_mechanical_prep', syn: ['oral_mechanical_prep', 'mechanical_oral_abx'], l: 'Chuẩn bị đại tràng cơ học đầy đủ' },
                        { v: 'enema_only', syn: [], l: 'Thụt tháo trực tràng' },
                        { v: 'eras_no_prep', syn: ['no_prep_eras', 'eras_no_mechanical'], l: 'ERAS không chuẩn bị ruột cơ học' }
                    ].map(o => `<button type="button" class="sap-chip ${(b2.bowelPrepPlan === o.v || o.syn.includes(b2.bowelPrepPlan)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'benignAbdominalContext', { bowelPrepPlan: '${o.v}' })">${o.l}</button>`).join('')}
                </div>` : ''}
                ${stomaVal === 'stoma_closure' || ['stoma_closure', 'stoma_management', 'stoma_closure_reversal'].includes(b2.subType) ? `
                <div class="sap-filter-sub-label">Kiểm tra lưu thông đầu dưới trước đóng HMNT:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'endoscopy_or_contrast_patent', syn: ['confirmed_patent'], l: 'Nội soi / X-quang cản quang thông tốt' },
                        { v: 'stricture_planned_resection', syn: [], l: 'Có hẹp miệng nối — dự kiến cắt nối lại' }
                    ].map(o => `<button type="button" class="sap-chip ${(b2.distalLimbCheck === o.v || o.syn.includes(b2.distalLimbCheck)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'benignAbdominalContext', { distalLimbCheck: '${o.v}' })">${o.l}</button>`).join('')}
                </div>` : ''}
            </div>`;
        }

        if (pgVal === 'cancer_confirmed') {
            const b3 = ctx.cancerContext || {};
            const locs = b3.tumorLocation || [];
            const hasAnal = locs.includes('anal_canal');
            const hasColorectal = locs.some(l => l !== 'anal_canal');
            const isDiscordantMultiSite = hasAnal && hasColorectal;
            const isSpecialHistology = b3.preopHistology === 'neuroendocrine_gist_other';
            const activeRuleSetId = (!locs.length || isDiscordantMultiSite || isSpecialHistology)
                ? null
                : ((hasAnal && !hasColorectal && b3.preopHistology === 'scc') ? 'AJCC_V9_2023_ANUS' : 'AJCC_8_CH20_COLORECTAL');
            const cardDef = SAP_TNM_CARD_DEFS[activeRuleSetId || 'AJCC_8_CH20_COLORECTAL'];
            const hasNeoadjuvant = ['post_neoadjuvant_crt', 'post_long_course_crt', 'post_tnt', 'post_systemic_chemo'].includes(b3.multimodalStatus);
            const activeTab = (hasNeoadjuvant && this._tnmTimingTab === 'yc') ? 'yc' : 'c';
            const baseSt = b3.baselineClinicalStage || b3.clinicalStage || {};
            const ycSt = b3.restagingPostNeoadjuvant || {};
            const st = activeTab === 'yc' ? ycSt : baseSt;
            const pfx = activeTab === 'yc' ? 'yc' : 'c';
            const curT = String(activeTab === 'yc' ? (st.ycT || st.T || '') : (st.cT || st.T || '')).replace(/^(yc|c)/i, '');
            const curN = String(activeTab === 'yc' ? (st.ycN || st.N || '') : (st.cN || st.N || '')).replace(/^(yc|c)/i, '');
            const curM = String(activeTab === 'yc' ? (st.ycM || st.M || '') : (st.cM || st.M || '')).replace(/^(yc|c)/i, '');
            const isRectal = locs.some(l => String(l).startsWith('rectum_') || l === 'anal_canal');
            const cfg = this.getConfig();
            const locOpts = [
                { v: 'right_colon', syn: ['cecum_right_colon'], l: 'Đại tràng phải' },
                { v: 'transverse_colon', syn: [], l: 'Đại tràng ngang' },
                { v: 'left_colon', syn: [], l: 'Đại tràng trái' },
                { v: 'sigmoid', syn: ['sigmoid_colon'], l: 'Đại tràng chậu hông (Sigma)' },
                { v: 'rectum_upper', syn: ['rectum_high'], l: 'Trực tràng cao' },
                { v: 'rectum_mid', syn: [], l: 'Trực tràng giữa' },
                { v: 'rectum_low', syn: [], l: 'Trực tràng thấp' },
                { v: 'anal_canal', syn: [], l: 'Ống hậu môn' }
            ];
            return `
            <div class="${wrapperClass}" id="sap-f-context-module">
                <div class="sap-field-label" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;">
                    <span>${this._ico('🎗️')} Hồ sơ Ung thư Đại trực tràng – Ống hậu môn (GPB, cTNM/ycTNM, CRM, EMVI, MDT)</span>
                    <span class="sap-tag">${Utils.escapeHtml(activeRuleSetId ? cardDef.editionTitle : 'Không tự suy giai đoạn gộp')}</span>
                </div>
                <div class="sap-filter-sub-label">Vị trí u (chọn ≥ 2 nếu u đồng thời đa ổ):</div>
                <div class="sap-chip-group">
                    ${locOpts.map(o => `<button type="button" class="sap-chip ${(locs.includes(o.v) || o.syn.some(x => locs.includes(x))) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.toggleCancerLocation(${s.id}, '${o.v}')">${o.l}</button>`).join('')}
                </div>

                <div class="sap-filter-sub-label">Giải phẫu bệnh trước mổ:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'adenocarcinoma', syn: ['adenocarcinoma_well_mod'], l: 'Carcinôm tuyến (Adenocarcinoma)' },
                        { v: 'mucinous_signet', syn: ['adenocarcinoma_poor_mucinous_signet'], l: 'Carcinôm nhầy / tế bào nhẫn' },
                        { v: 'scc', syn: [], l: 'Carcinôm tế bào gai (SCC)' },
                        { v: 'neuroendocrine_gist_other', syn: [], l: 'Thần kinh nội tiết / GIST / Khác' }
                    ].map(o => `<button type="button" class="sap-chip ${(b3.preopHistology === o.v || o.syn.includes(b3.preopHistology)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'cancerContext', { preopHistology: '${o.v}' })">${o.l}</button>`).join('')}
                </div>

                <div class="sap-filter-sub-label">Điều trị đa mô thức trước mổ:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'upfront_surgery', syn: [], l: 'Mổ kỳ đầu' },
                        { v: 'post_neoadjuvant_crt', syn: ['post_long_course_crt'], l: 'Sau hóa xạ trị tiền phẫu (CRT)' },
                        { v: 'post_tnt', syn: [], l: 'Sau điều trị tân bổ trợ toàn diện (TNT)' },
                        { v: 'post_systemic_chemo', syn: [], l: 'Sau hóa trị toàn thân' }
                    ].map(o => `<button type="button" class="sap-chip ${(b3.multimodalStatus === o.v || o.syn.includes(b3.multimodalStatus)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'cancerContext', { multimodalStatus: '${o.v}' })">${o.l}</button>`).join('')}
                </div>

                ${isDiscordantMultiSite || isSpecialHistology ? `
                <div class="sap-alert sap-alert--warning" style="margin:6px 0;font-size:13px;">
                    ${isDiscordantMultiSite
                        ? '<strong>Đa ổ khác hệ phân loại (Ống hậu môn + Đại trực tràng):</strong> Hệ thống giữ nguyên các thành tố T·N·M đã chọn nhưng <code>ruleSetId = null</code> (không tự suy gộp giai đoạn).'
                        : '<strong>Giải phẫu bệnh đặc thù (NET / GIST / Khác):</strong> Không áp bảng AJCC Adenocarcinoma/SCC tự động (<code>SPECIAL_HISTOLOGY_NO_AUTO_MERGE</code>).'}
                </div>` : ''}

                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-top:4px;">
                    <div class="sap-filter-sub-label">Phân giai đoạn lâm sàng ${pfx}T · ${pfx}N · ${pfx}M (bố cục thẻ mô tả chuẩn SurgiLog):</div>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        ${hasNeoadjuvant ? `
                        <button type="button" class="sap-chip ${activeTab === 'c' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.setTnmTimingTab(${s.id}, 'c')">Lần đầu trước điều trị (cTNM)</button>
                        <button type="button" class="sap-chip ${activeTab === 'yc' ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage.setTnmTimingTab(${s.id}, 'yc')">Đánh giá lại sau tân bổ trợ (ycTNM)</button>` : ''}
                        ${st.stageGroup && cfg.enableAutoStageDerivation
                            ? `<span class="sap-col-inline sap-col-inline--ok">Giai đoạn: <strong>${Utils.escapeHtml(st.stageGroup)}</strong></span>`
                            : `<span class="sap-tag" title="Cần BS chuyên môn thẩm định trước khi bật tự suy giai đoạn">Tự suy giai đoạn: ${cfg.enableAutoStageDerivation ? 'Đang bật' : 'Chờ thẩm định'}</span>`}
                    </div>
                </div>

                <div class="sap-tnm-section">
                    <div class="sap-tnm-axis-label">Khối u nguyên phát (${pfx}T):</div>
                    <div class="sap-tnm-grid">
                        ${cardDef.T.map(item => {
                            const fullCode = item.code.toLowerCase() === 'tx' ? 'Tx' : `${pfx}${item.code}`;
                            const isSel = curT.toLowerCase() === item.code.toLowerCase();
                            return `<button type="button" class="sap-tnm-card ${isSel ? 'is-selected' : ''}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.updateCancerStage(${s.id}, 'T', '${fullCode}', '${activeTab}')">
                                <span class="sap-tnm-card-code">${Utils.escapeHtml(fullCode)}</span>
                                <span class="sap-tnm-card-desc">${Utils.escapeHtml(item.desc)}</span>
                            </button>`;
                        }).join('')}
                    </div>
                    <div class="sap-tnm-axis-label">Hạch bạch huyết vùng (${pfx}N):</div>
                    <div class="sap-tnm-grid">
                        ${cardDef.N.map(item => {
                            const fullCode = item.code.toLowerCase() === 'nx' ? 'Nx' : `${pfx}${item.code}`;
                            const isSel = curN.toLowerCase() === item.code.toLowerCase();
                            return `<button type="button" class="sap-tnm-card ${isSel ? 'is-selected' : ''}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.updateCancerStage(${s.id}, 'N', '${fullCode}', '${activeTab}')">
                                <span class="sap-tnm-card-code">${Utils.escapeHtml(fullCode)}</span>
                                <span class="sap-tnm-card-desc">${Utils.escapeHtml(item.desc)}</span>
                            </button>`;
                        }).join('')}
                    </div>
                    <div class="sap-tnm-axis-label">Di căn xa (${pfx}M):</div>
                    <div class="sap-tnm-grid">
                        ${cardDef.M.map(item => {
                            const fullCode = item.code.toLowerCase() === 'mx' ? 'Mx' : `${pfx}${item.code}`;
                            const isSel = curM.toLowerCase() === item.code.toLowerCase();
                            return `<button type="button" class="sap-tnm-card ${isSel ? 'is-selected' : ''}" ${!canEdit ? 'disabled' : ''}
                                onclick="SurgeryApprovalPage.updateCancerStage(${s.id}, 'M', '${fullCode}', '${activeTab}')">
                                <span class="sap-tnm-card-code">${Utils.escapeHtml(fullCode)}</span>
                                <span class="sap-tnm-card-desc">${Utils.escapeHtml(item.desc)}</span>
                            </button>`;
                        }).join('')}
                    </div>
                </div>
                ${[curT, curN, curM].some(x => ['tx', 'nx', 'mx'].includes(x.toLowerCase())) ? `
                <input type="text" class="sap-input" placeholder="Ghi rõ lý do phân giai đoạn Tx / Nx / Mx..."
                    aria-label="Ghi chú phân giai đoạn Tx Nx Mx"
                    value="${Utils.escapeHtml(st.stagingNote || '')}" ${!canEdit ? 'disabled' : ''}
                    onchange="SurgeryApprovalPage.updateCancerStage(${s.id}, 'stagingNote', this.value, '${activeTab}')">` : ''}

                ${isRectal ? `
                <div class="sap-filter-sub-label">Diện cắt vòng quanh (CRM) trên MRI tiểu khung (yếu tố tiên lượng độc lập, tách khỏi TNM):</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'crm_clear', l: 'CRM âm tính (an toàn > 1mm)' },
                        { v: 'crm_threatened_or_positive', l: 'CRM bị đe dọa / dương tính (≤ 1mm)' },
                        { v: 'unknown_no_pelvic_mri', l: 'Chưa có MRI chậu (ghi lý do)' }
                    ].map(o => `<button type="button" class="sap-chip ${b3.crmStatus === o.v ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'cancerContext', { crmStatus: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
                ${b3.crmStatus === 'unknown_no_pelvic_mri' ? `
                <input type="text" class="sap-input" placeholder="Ghi lý do chưa chụp được MRI tiểu khung (chống chỉ định kim loại, u chảy máu...)..."
                    aria-label="Lý do chưa có MRI tiểu khung"
                    value="${Utils.escapeHtml(b3.crmNote || '')}" ${!canEdit ? 'disabled' : ''}
                    onchange="SurgeryApprovalPage.updateContextField(${s.id}, 'cancerContext', { crmNote: this.value })">` : ''}
                <div class="sap-filter-sub-label">Xâm lấn mạch máu ngoài thành (EMVI) trên MRI tiểu khung:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'emvi_negative', l: 'EMVI âm tính (-)' },
                        { v: 'emvi_positive', l: 'EMVI dương tính (+)' },
                        { v: 'not_assessed', l: 'Chưa đánh giá EMVI' }
                    ].map(o => `<button type="button" class="sap-chip ${b3.emviStatus === o.v ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'cancerContext', { emviStatus: '${o.v}' })">${o.l}</button>`).join('')}
                </div>` : ''}

                <div class="sap-filter-sub-label">Hội chẩn Ung bướu / Đa chuyên khoa (MDT):</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'mdt_completed', syn: [], l: 'Đã hội chẩn MDT / Ung bướu' },
                        { v: 'standard_guideline_no_mdt_needed', syn: ['not_required_standard'], l: 'Phác đồ chuẩn thường quy (không cần MDT)' },
                        { v: 'mdt_pending', syn: [], l: 'Đang chờ kết luận MDT' }
                    ].map(o => `<button type="button" class="sap-chip ${(b3.mdtReviewStatus === o.v || o.syn.includes(b3.mdtReviewStatus)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'cancerContext', { mdtReviewStatus: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
            </div>`;
        }

        if (pgVal === 'neoplasm_suspected_or_special') {
            const b4 = ctx.specialNeoplasmContext || {};
            return `
            <div class="${wrapperClass}" id="sap-f-context-module">
                <div class="sap-field-label">${this._ico('🧬')} Hồ sơ U tân sinh đặc thù / Nghi ác chưa GPB</div>
                <div class="sap-filter-sub-label">Phân nhóm tổn thương:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'gist_or_submucosal', syn: ['gist_submucosal'], l: 'GIST / U dưới niêm mạc' },
                        { v: 'net', syn: ['gist_net'], l: 'U thần kinh nội tiết (NET)' },
                        { v: 'giant_polyp_dysplasia', syn: ['large_villous_polyp'], l: 'Polyp lớn loạn sản cao' },
                        { v: 'presacral_retroperitoneal_tumor', syn: ['presacral_retroperitoneal_pelvic', 'recurrent_pelvic_tumor'], l: 'U trước xương cùng / tiểu khung – sau phúc mạc' },
                        { v: 'suspected_malignancy_biopsy_negative', syn: [], l: 'U nghi ác sinh thiết âm tính / hẹp' }
                    ].map(o => `<button type="button" class="sap-chip ${(b4.neoplasmCategory === o.v || o.syn.includes(b4.neoplasmCategory)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'specialNeoplasmContext', { neoplasmCategory: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
                <div class="sap-filter-sub-label">Tình trạng sinh thiết trước mổ:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'biopsy_confirmed_special', syn: ['positive_specific'], l: 'Đã có GPB / Hóa mô miễn dịch' },
                        { v: 'submucosal_not_biopsied', syn: [], l: 'U dưới niêm / trước xương cùng không sinh thiết' },
                        { v: 'stenotic_or_bleeding_failed_biopsy', syn: ['negative_inconclusive_with_reason'], l: 'Hẹp khít / chảy máu sinh thiết chưa ra u' }
                    ].map(o => `<button type="button" class="sap-chip ${(b4.biopsyStatus === o.v || o.syn.includes(b4.biopsyStatus)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'specialNeoplasmContext', { biopsyStatus: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
                ${b4.biopsyStatus === 'stenotic_or_bleeding_failed_biopsy' ? `
                <input type="text" class="sap-input" placeholder="Ghi rõ lý do chưa có GPB dương tính trước mổ..."
                    aria-label="Lý do chưa có giải phẫu bệnh trước mổ"
                    value="${Utils.escapeHtml(b4.missingBiopsyReason || '')}" ${!canEdit ? 'disabled' : ''}
                    onchange="SurgeryApprovalPage.updateContextField(${s.id}, 'specialNeoplasmContext', { missingBiopsyReason: this.value })">` : ''}
                <div class="sap-filter-sub-label">Đánh giá lan rộng trên CT / MRI:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'localized_resectable', syn: ['pelvic_mri_eus_done'], l: 'Khu trú — đã đánh giá MRI / EUS cắt trọn R0' },
                        { v: 'adjacent_organ_involvement', syn: ['ct_mri_multiphase_done'], l: 'Xâm lấn / dính tạng lân cận (CT / MRI đa thì)' }
                    ].map(o => `<button type="button" class="sap-chip ${(b4.extentEvaluation === o.v || o.syn.includes(b4.extentEvaluation)) ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'specialNeoplasmContext', { extentEvaluation: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
                <div class="sap-filter-sub-label">Hội chẩn chuyên môn:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'mdt_completed', l: 'Đã hội chẩn khoa / liên chuyên khoa' },
                        { v: 'department_board_reviewed', l: 'Đã thông qua giao ban chuyên môn khoa' }
                    ].map(o => `<button type="button" class="sap-chip ${b4.mdtReviewStatus === o.v ? 'sap-chip--selected' : ''}" ${!canEdit ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.updateContextField(${s.id}, 'specialNeoplasmContext', { mdtReviewStatus: '${o.v}' })">${o.l}</button>`).join('')}
                </div>
            </div>`;
        }
        return '';
    },

    // ── BƯỚC 2.4, 2.5, 2.7: Step ③ Bảng kiểm (5 Independent Rows + Synced Strip + 3-Segment Control + 10s Undo) ──
    _renderStep3Html(s, actor, canEdit, stepMiss, returnedSet) {
        const isTrainee = SAP_TRAINEE_IDS.has(actor.staffId);
        const isAttending = SAP_ATTENDING_IDS.has(actor.staffId) || SAP_BCN_IDS.has(actor.staffId);
        const ck = s.preopChecklist || {};
        const pgVal = s.clinicalClassification?.pathologyGroup?.confirmedValue || '';
        const pcClass = s.clinicalClassification?.procedureClass?.confirmedClass || '';

        // Preview exact items that "Xác nhận nhanh mục thường quy" will modify (BƯỚC 2.7)
        const bulkWillChange = [];
        for (const meta of SAP_CK_INDEPENDENT_ITEMS.filter(m => !m.attendingOnly)) {
            const st = ck[meta.code]?.state || 'unverified';
            if (['unverified', 'prepared_ok'].includes(st)) {
                if (isTrainee && st === 'prepared_ok') continue;
                bulkWillChange.push(meta.title);
            }
        }
        const canRunBulk = canEdit && Boolean(pgVal && pgVal !== 'unknown' && pcClass);
        const showUndoToastBar = Boolean(s._bulkUndoSnapshot) && Date.now() < this._bulkUndoExpiresAt;

        // Mục 2.4 Synced Summary Strip ("✓ theo mục ②")
        const ck03HighRisk = this._hasHighRiskPreopHistory(s.clinicalChips || {});
        const ck03Ok = ck03HighRisk
            ? ((isTrainee
                ? ['prepared_ok', 'verified_abnormal_planned'].includes(ck['CK-03']?.state)
                : ck['CK-03']?.state === 'verified_abnormal_planned') && Boolean(String(ck['CK-03']?.clinicalPlanNote || '').trim()))
            : ['verified_ok', 'verified_abnormal_planned', 'prepared_ok'].includes(ck['CK-03']?.state);
        const ck03TargetField = ck03HighRisk ? 'sap-f-high-risk-plan' : 'sap-f-comorbidities';
        const ck07Ok = ['verified_ok', 'prepared_ok'].includes(ck['CK-07']?.state);
        const ck05Ok = ['verified_ok', 'verified_abnormal_planned', 'not_applicable', 'prepared_ok'].includes(ck['CK-05']?.state);

        const commonMeta = SAP_CK_INDEPENDENT_ITEMS.filter(m => !m.attendingOnly);
        const attendingMeta = SAP_CK_INDEPENDENT_ITEMS.filter(m => m.attendingOnly);
        const staleCodes = ['CK-01', 'CK-02', 'CK-03', 'CK-04', 'CK-05', 'CK-06', 'CK-07', 'CK-08'].filter(cd => ck[cd]?.needsReverify === true);

        return `
        <section class="sap-section" id="sap-step-card-3" aria-label="Bước 3 Bảng kiểm tiền phẫu và Cam kết của BS chính">
            <div class="sap-section-header">
                <h3 class="sap-section-title">Bước ③ Bảng kiểm tiền phẫu & Xác nhận BS chính</h3>
                <span class="sap-step-nav-pill ${stepMiss.length === 0 ? 'sap-step-nav-pill--done' : 'sap-step-nav-pill--todo'}">
                    ${stepMiss.length === 0 ? '✓ Hoàn tất' : `Còn ${stepMiss.length} mục`}
                </span>
            </div>

            ${staleCodes.length > 0 ? `
            <div class="sap-alert sap-alert--warning" id="sap-stale-reverify-banner" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                <div>
                    <strong>${this._ico('⚠️')} Dữ liệu vừa thay đổi — cần BS chính xác nhận lại (${staleCodes.length} mục):</strong>
                    <span>Một bác sĩ khác vừa cập nhật dữ kiện lâm sàng liên quan (${Utils.escapeHtml(staleCodes.join(', '))}).</span>
                </div>
                ${canEdit && isAttending ? `
                <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-reverify-stale" onclick="SurgeryApprovalPage.confirmMyDirectExamItems(${s.id})">
                    ${this._ico('✓')} <span>Xác nhận lại mục tôi trực tiếp kiểm tra</span>
                </button>` : ''}
            </div>` : ''}

            <!-- Mục 2.4: Đồng bộ tự động từ Bước ② -->
            <div class="sap-synced-strip">
                <span style="font-weight:700;color:var(--text-heading);">Đồng bộ tự động từ Bước ②:</span>
                <div class="sap-synced-pills">
                    <span class="sap-synced-pill ${ck03Ok ? '' : 'sap-synced-pill--pending'}"
                        ${!ck03Ok ? `onclick="SurgeryApprovalPage.jumpToStep(${s.id}, 2, '${ck03TargetField}')"` : ''}>
                        ${this._ico(ck03Ok ? '✓' : '⏳')} <span>Tiền sử & Kháng đông: ${ck03Ok ? '✓ theo mục ②' : (ck03HighRisk ? 'Cần kế hoạch mục ②' : 'Chờ mục ②')}</span>
                    </span>
                    <span class="sap-synced-pill ${ck07Ok ? '' : 'sap-synced-pill--pending'}"
                        ${!ck07Ok ? `onclick="SurgeryApprovalPage.jumpToStep(${s.id}, 2, 'sap-f-blood-devices')"` : ''}>
                        ${this._ico(ck07Ok ? '✓' : '⏳')} <span>Máu & Thiết bị: ${ck07Ok ? '✓ theo mục ②' : 'Chờ mục ②'}</span>
                    </span>
                    <span class="sap-synced-pill ${ck05Ok ? '' : 'sap-synced-pill--pending'}"
                        ${!ck05Ok ? `onclick="SurgeryApprovalPage.jumpToStep(${s.id}, 2, 'sap-f-context-module')"` : ''}>
                        ${this._ico(ck05Ok ? '✓' : '⏳')} <span>GPB & Giai đoạn: ${ck05Ok ? '✓ theo mục ②' : 'Chờ mục ②'}</span>
                    </span>
                </div>
            </div>

            <!-- BƯỚC 2.7: Xác nhận nhanh có danh sách xem trước + Thanh Hoàn tác 10 giây -->
            ${showUndoToastBar ? `
            <div class="sap-undo-bar" role="status" aria-live="polite">
                <span>${this._ico('⚡')} Đã xác nhận nhanh các mục thường quy. Bạn có thể hoàn tác trong 10 giây.</span>
                <button type="button" class="sap-btn" id="sap-btn-undo-bulk" onclick="SurgeryApprovalPage.undoBulkConfirm(${s.id})">
                    ${this._ico('↩️')} <span>Hoàn tác</span>
                </button>
            </div>` : ''}

            ${canEdit ? `
            <div class="sap-step-suggest-box">
                <div class="sap-step-suggest-text">
                    <strong>${this._ico('⚡')} Xác nhận nhanh mục thường quy:</strong>
                    ${!canRunBulk
                        ? 'Hoàn tất Nhóm bệnh và Kỹ thuật ở Bước ① trước khi dùng nút này.'
                        : (bulkWillChange.length > 0
                            ? `Sẽ đánh dấu Đạt cho: <strong>${Utils.escapeHtml(bulkWillChange.join(' · '))}</strong> (không tự động đánh dấu Phim gốc và Cam kết PT).`
                            : 'Tất cả 3 mục thường quy chung đã được đánh dấu.')}
                </div>
                <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-bulk-routine"
                    ${!canRunBulk || bulkWillChange.length === 0 ? 'disabled' : ''}
                    onclick="SurgeryApprovalPage.runBulkConfirm(${s.id})">
                    ${this._ico('⚡')} <span>Xác nhận nhanh (${bulkWillChange.length})</span>
                </button>
            </div>` : ''}

            <!-- 3 Mục chung độc lập -->
            <div class="sap-ck-list">
                ${commonMeta.map(meta => this._renderChecklistItemRow(s, meta, ck[meta.code], actor, canEdit, returnedSet)).join('')}
            </div>

            <!-- Khu vực riêng của Bác sĩ chính (2 mục bắt buộc BS chính: Phim/nội soi gốc + Cam kết PT) -->
            <div class="sap-section sap-section--attending ${this._highlightFieldId === 'sap-attending-only-box' ? 'sap-field--missing-focus' : ''}" id="sap-attending-only-box">
                <div class="sap-section-header">
                    <h4 class="sap-section-title">${this._ico('🩺')} Khu vực dành riêng cho Bác sĩ mổ chính</h4>
                    ${isTrainee
                        ? `<span class="sap-tag">Học viên chỉ xem — Chờ BS chính xác nhận</span>`
                        : (canEdit && isAttending ? `<button type="button" class="sap-btn" onclick="SurgeryApprovalPage.confirmMyDirectExamItems(${s.id})">${this._ico('✓')} <span>Xác nhận mục tôi trực tiếp khám / kiểm tra</span></button>` : '')}
                </div>
                <div class="sap-ck-list">
                    ${attendingMeta.map(meta => this._renderChecklistItemRow(s, meta, ck[meta.code], actor, canEdit && isAttending, returnedSet)).join('')}
                </div>
            </div>
        </section>`;
    },

    _renderChecklistItemRow(s, meta, itemObj, actor, rowEditable, returnedSet) {
        const it = itemObj || { state: 'unverified' };
        const st = it.state || 'unverified';
        const isTrainee = SAP_TRAINEE_IDS.has(actor.staffId);
        const pgVal = s.clinicalClassification?.pathologyGroup?.confirmedValue || '';
        const pcClass = s.clinicalClassification?.procedureClass?.confirmedClass || '';
        const rowId = `sap-ck-row-${meta.code}`;
        const rowCls = `sap-ck-row ${it.needsReverify ? 'sap-ck-row--stale' : ''} ${returnedSet.has(rowId) ? 'sap-field--returned-highlight' : ''} ${this._highlightFieldId === rowId ? 'sap-field--missing-focus' : ''}`;

        // Allow NA segment?
        let canChooseNa = Boolean(meta.allowNotApplicable || meta.allowNotIndicatedWithReason);
        if (meta.allowMinorAnorectalNA) {
            canChooseNa = pgVal === 'benign_anorectal' && ['PT-II', 'PT-III'].includes(pcClass);
        }

        const verifiedName = it.verifiedByStaffId ? Utils.getStaffName(it.verifiedByStaffId) : '';
        const prepName = it.preparedByStaffId ? Utils.getStaffName(it.preparedByStaffId) : '';
        const statusByText = st === 'deferred_emergency'
            ? '⚡ Hoãn bổ sung sau mổ (ngoại lệ cấp cứu)'
            : (verifiedName
                ? `BS xác nhận: ${verifiedName}`
                : (prepName ? `HV rà sơ bộ: ${prepName} (chờ BS chính)` : 'Chưa xác nhận'));

        const isOkActive = !it.needsReverify && (isTrainee ? st === 'prepared_ok' : st === 'verified_ok');
        const isPrepBadge = !isTrainee && st === 'prepared_ok';
        const isWarnActive = !it.needsReverify && st === 'verified_abnormal_planned';
        const isNaActive = !it.needsReverify && ['not_applicable', 'not_indicated'].includes(st);

        return `
        <div class="${rowCls}" id="${rowId}" title="Mã nội bộ nhật ký: ${meta.code}">
            <div class="sap-ck-main">
                <div class="sap-ck-info">
                    <div class="sap-ck-title">
                        <span>${Utils.escapeHtml(meta.title)}</span>
                        ${it.needsReverify ? `<span class="sap-stale-pill">${this._ico('⚠️')} Dữ liệu vừa thay đổi — cần BS chính xác nhận lại</span>` : ''}
                    </div>
                    <div class="sap-ck-desc">${Utils.escapeHtml(meta.desc)} · <strong>${Utils.escapeHtml(statusByText)}</strong></div>
                </div>
                ${isTrainee ? `
                <div class="sap-seg-control" role="group" aria-label="${Utils.escapeHtml(meta.title)}">
                    <button type="button" class="sap-seg-btn ${isOkActive ? 'is-prep' : ''}" ${!rowEditable ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.setChecklistState(${s.id}, '${meta.code}', '${isOkActive ? 'unverified' : 'prepared_ok'}')">
                        ${this._ico('✓')} <span>${isOkActive ? 'Đã rà sơ bộ' : 'Đánh dấu Đạt sơ bộ'}</span>
                    </button>
                </div>` : `
                <div class="sap-seg-control" role="group" aria-label="${Utils.escapeHtml(meta.title)}">
                    <button type="button" class="sap-seg-btn ${isOkActive ? 'is-ok' : (isPrepBadge ? 'is-prep' : '')}" ${!rowEditable ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.setChecklistState(${s.id}, '${meta.code}', 'verified_ok')">
                        ${this._ico('✓')} <span>${isPrepBadge ? 'Đạt (HV đã rà)' : 'Đạt'}</span>
                    </button>
                    <button type="button" class="sap-seg-btn ${isWarnActive ? 'is-warn' : ''}" ${!rowEditable ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.setChecklistState(${s.id}, '${meta.code}', 'verified_abnormal_planned')">
                        ${this._ico('⚠️')} <span>Bất thường</span>
                    </button>
                    ${canChooseNa ? `
                    <button type="button" class="sap-seg-btn ${isNaActive ? 'is-na' : ''}" ${!rowEditable ? 'disabled' : ''}
                        onclick="SurgeryApprovalPage.setChecklistState(${s.id}, '${meta.code}', '${meta.naState}')">
                        <span>${Utils.escapeHtml(meta.naShortLabel)}</span>
                    </button>` : ''}
                </div>`}
            </div>

            ${meta.hasSubChecks ? this._renderSubSwitchesHtml(s, it.subChecks || {}, isTrainee, rowEditable) : ''}

            ${st === 'verified_abnormal_planned' || (meta.code === 'CK-01' && st === 'not_indicated') ? `
            <input type="text" class="sap-input"
                placeholder="${st === 'not_indicated' ? 'Ghi rõ lý do không chỉ định xét nghiệm tiền phẫu (tối thiểu 5 ký tự)...' : 'Ghi rõ bất thường và kế hoạch xử trí an toàn trước/trong mổ...'}"
                aria-label="Kế hoạch xử trí cho ${Utils.escapeHtml(meta.title)}"
                value="${Utils.escapeHtml(it.clinicalPlanNote || '')}" ${!rowEditable ? 'disabled' : ''}
                onchange="SurgeryApprovalPage.setChecklistNote(${s.id}, '${meta.code}', '${st}', this.value)">` : ''}
        </div>`;
    },

    // BƯỚC 2.5: 1-Row Compact Switches for Khám tiền mê · ECG · X-quang ngực · Siêu âm tim
    _renderSubSwitchesHtml(s, subs, isTrainee, rowEditable) {
        const keys = ['preAnesthesiaExam', 'ecg', 'chestImaging', 'echo'];
        return `
        <div class="sap-subswitches-row" role="group" aria-label="Các thăm dò tiền mê và tim phổi">
            <span class="sap-filter-sub-label">Thăm dò cụ thể:</span>
            ${keys.map(k => {
                const sv = subs[k] || 'unverified';
                const isOk = ['verified_ok', 'prepared_ok', 'ready_for_preanesthesia', 'verified_abnormal_planned'].includes(sv);
                const isNa = sv === 'not_indicated';
                const stateTxt = isOk ? 'Đạt' : (isNa ? 'Không CĐ' : 'Chưa chọn');
                return `
                <button type="button" class="sap-subswitch-btn ${isOk ? 'is-ok' : (isNa ? 'is-na' : '')}" ${!rowEditable ? 'disabled' : ''}
                    onclick="SurgeryApprovalPage.cycleSubCheck(${s.id}, '${k}', '${sv}', ${Boolean(isTrainee)})">
                    ${this._ico(isOk ? '✓' : (isNa ? '—' : '○'))}
                    <span>${Utils.escapeHtml(SAP_SUBCHECK_LABELS[k])}: <strong>${stateTxt}</strong></span>
                </button>`;
            }).join('')}
        </div>`;
    },

    // ── BƯỚC 3.2 & 3.3: BCN 1-Page Executive Summary ("xem ngoại lệ trước" + So sánh Chờ duyệt lại) ──
    _renderBcnExecutiveSummaryHtml(s, cfg, actor, missing) {
        const cc = s.clinicalClassification || {};
        const pgVal = cc.pathologyGroup?.confirmedValue || cc.pathologyGroup?.suggestedValue || '';
        const pgLabel = SAP_PATHOLOGY_GROUPS.find(g => g.value === pgVal)?.label || pgVal || 'Chưa xác nhận';
        const pcObj = cc.procedureClass || {};
        const colObj = cc.columnCompliance || {};
        const chips = s.clinicalChips || {};
        const ck = s.preopChecklist || {};
        const app = s.approval || {};
        const st = app.status || 'draft_unsubmitted';
        const urgLabel = SAP_URGENCY_OPTIONS.find(u => u.value === (cc.urgencyLevel || 'elective'))?.label || cc.urgencyLevel;
        const procName = (this._catalogData?.procedures || []).find(p => p.id === (pcObj.confirmedCatalogEntryId || pcObj.suggestedCatalogEntryId))?.name || s.method || '—';

        const syncedCkTitles = {
            'CK-03': 'Tiền sử toàn diện & Thuốc chống huyết khối',
            'CK-05': 'Giải phẫu bệnh & Giai đoạn u',
            'CK-07': 'Dự trù máu & thiết bị đặc thù'
        };
        const riskFlags = this._computeCaseRiskFlags(s, cfg);
        const abnItems = [];
        for (const [code, it] of Object.entries(ck)) {
            if (it && it.state === 'verified_abnormal_planned') {
                const title = SAP_CK_INDEPENDENT_ITEMS.find(m => m.code === code)?.title
                    || syncedCkTitles[code]
                    || 'Mục kiểm tra tiền phẫu';
                abnItems.push({ title, note: it.clinicalPlanNote || 'Chưa ghi kế hoạch' });
            }
        }

        // BƯỚC 3.3: Re-approval Comparison Diff ("Chờ duyệt lại": Cũ -> Mới, tô vàng)
        const showDiff = st === 'reapproval_required' || Boolean(app.lastApprovedSnapshot);
        const diffRows = showDiff ? this._computeReapprovalDiffRows(s) : [];

        // Special context summary (100% Vietnamese labels via SSoT SAP_CONTEXT_ENUM_LABELS, zero raw enum strings — BƯỚC 2.3 & BUG-204)
        const trCtx = v => {
            if (!v) return '—';
            if (SAP_CONTEXT_ENUM_LABELS[v]) return SAP_CONTEXT_ENUM_LABELS[v];
            return String(v).replace(/_/g, ' ');
        };
        const ctxLines = [];
        const ctx = chips.contextChips || {};
        if (pgVal === 'cancer_confirmed') {
            const b3 = ctx.cancerContext || {};
            const stg = b3.baselineClinicalStage || b3.clinicalStage || {};
            const ycStg = b3.restagingPostNeoadjuvant || {};
            const baseTxt = [stg.cT || stg.T, stg.cN || stg.N, stg.cM || stg.M].filter(Boolean).join('') || '—';
            const ycTxt = [ycStg.ycT || ycStg.T, ycStg.ycN || ycStg.N, ycStg.ycM || ycStg.M].filter(Boolean).join('');
            ctxLines.push(`Vị trí u: ${(b3.tumorLocation || []).map(trCtx).join(' · ') || '—'}`);
            ctxLines.push(`GPB & Giai đoạn: ${trCtx(b3.preopHistology)} · ${baseTxt}${ycTxt ? ` → Sau tân bổ trợ: ${ycTxt}` : ''}${stg.stageGroup && cfg.enableAutoStageDerivation ? ` (${stg.stageGroup})` : ''}`);
            if (b3.crmStatus && b3.crmStatus !== 'not_applicable') {
                const emviTxt = b3.emviStatus ? ` · EMVI: ${trCtx(b3.emviStatus)}` : '';
                ctxLines.push(`MRI chậu: ${b3.crmStatus === 'crm_clear' ? 'CRM âm tính (>1mm)' : (b3.crmStatus === 'crm_threatened_or_positive' ? '⚠️ CRM đe dọa / dương tính' : `⚠️ Chưa MRI (${b3.crmNote || ''})`)}${emviTxt}`);
            }
            ctxLines.push(`Đa mô thức & MDT: ${trCtx(b3.multimodalStatus)} · ${trCtx(b3.mdtReviewStatus)}`);
        } else if (pgVal === 'benign_anorectal') {
            const b1 = ctx.fistulaContext || {};
            ctxLines.push(`Phân loại HM: ${trCtx(b1.fistulaClassification)}${b1.fistulaImaging ? ` · Hình ảnh: ${trCtx(b1.fistulaImaging)}` : ''}`);
        } else if (pgVal === 'benign_colorectal_abdominal') {
            const b2 = ctx.benignAbdominalContext || {};
            const distalTxt = b2.distalLimbCheck ? ` · Đầu dưới: ${trCtx(b2.distalLimbCheck)}` : '';
            ctxLines.push(`Phân nhóm: ${trCtx(b2.subType)} · Chuẩn bị ruột: ${trCtx(b2.bowelPrepPlan)}${distalTxt}`);
        } else if (pgVal === 'neoplasm_suspected_or_special') {
            const b4 = ctx.specialNeoplasmContext || {};
            ctxLines.push(`U đặc thù: ${trCtx(b4.neoplasmCategory)} · Sinh thiết: ${trCtx(b4.biopsyStatus)} · Lan rộng: ${trCtx(b4.extentEvaluation)}`);
        }

        const getFullDoctorTitleName = staffId => {
            const stObj = Store.getById('staff', Number(staffId || 0));
            if (stObj) return `${stObj.title ? stObj.title + ' ' : ''}${stObj.name}`;
            return Utils.getStaffName(staffId) || '';
        };
        const subSid = Number(app.submittedSnapshot?.submittedByStaffId || s.mainSurgeon || 0);
        const subByStaff = getFullDoctorTitleName(subSid) || 'Chưa trình';
        const rawContribs = (this._contribCache?.[s.id]?.contributors) || s.preparationContributors || [];
        const uniqueOtherContribs = rawContribs.filter(c => Number(c.staffId) && Number(c.staffId) !== subSid);
        const isContribOpen = Boolean(this._contribExpanded?.[s.id]);
        const preappBy = app.preapprovedSnapshot?.preapprovedByStaffId ? getFullDoctorTitleName(app.preapprovedSnapshot.preapprovedByStaffId) : '';
        const needDeputyEmergencyBackup = st === 'emergency_exception_pending_ack' && actor.staffId === SAP_DEPUTY_ID && !this._hasActiveDelegationForDeputy();
        const isCustomProc = Boolean(pcObj.isCustomOutsideCatalog || pcObj.isCustomProcedure);
        const bcnDraft = (this._bcnVerifyDraft && this._bcnVerifyDraft[s.id]) || {};
        const selVerClass = bcnDraft.verifiedClass || pcObj.verifiedClass || (pcObj.proposedClass && pcObj.proposedClass !== 'unclassified' ? pcObj.proposedClass : '');
        const selVerBasis = bcnDraft.verifiedBasisCode || pcObj.verifiedBasisCode || 'tt50_by_analogy';
        const isExtSurgeon = colObj.systemCheck === 'external_surgeon_verify_privilege';
        const extPrivChecked = bcnDraft.externalPrivilegeConfirmed !== undefined ? bcnDraft.externalPrivilegeConfirmed : Boolean(colObj.externalPrivilegeConfirmed);

        return `
        <section class="sap-exec-card" aria-label="Tóm tắt 1 trang dành cho Ban Chủ nhiệm phê duyệt">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--border-subtle);">
                <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;">
                    <h3 class="sap-section-title">${this._ico('⚡')} Tóm tắt 1 trang duyệt mổ BCN</h3>
                    ${riskFlags.length === 0
                        ? `<span class="sap-risk-pill sap-risk-pill--standard">${this._ico('✓')} <span>Hồ sơ chuẩn — Sẵn sàng duyệt nhanh</span></span>`
                        : riskFlags.map(f => `<span class="sap-risk-pill sap-risk-pill--${f.severity}">${this._ico(f.icon)} <span>${Utils.escapeHtml(f.label)}</span></span>`).join('')}
                </div>
                <button type="button" class="sap-btn" onclick="SurgeryApprovalPage.setBcnViewMode(${s.id}, 'steps')">
                    ${this._ico('📝')} <span>Mở chi tiết 3 bước</span>
                </button>
            </div>

            ${showDiff ? `
            <div class="sap-reapproval-diff" id="sap-reapproval-diff-box" role="region" aria-label="So sánh thay đổi so với bản đã duyệt trước đó">
                <div>
                    <strong>${this._ico('🔄')} So sánh với bản đã duyệt trước đó (bản duyệt ngày ${Utils.escapeHtml((app.lastApprovedSnapshot?.approvedAt || '').replace('T', ' ').slice(0, 16) || 'trước đó')} bởi ${Utils.escapeHtml(Utils.getStaffName(app.lastApprovedSnapshot?.approvedByStaffId) || 'BCN')}):</strong>
                </div>
                ${diffRows.length > 0 ? diffRows.map(r => `
                <div class="sap-diff-row">
                    <strong>${Utils.escapeHtml(r.field)}:</strong>
                    <span class="sap-diff-old">${Utils.escapeHtml(r.oldVal)}</span>
                    <span aria-hidden="true">→</span>
                    <span class="sap-diff-new">${Utils.escapeHtml(r.newVal)}</span>
                </div>`).join('') : `
                <div class="sap-diff-row">
                    <strong>Lý do kích hoạt duyệt lại:</strong>
                    <span class="sap-diff-new">${Utils.escapeHtml(this._humanizeInvalidationReason(app.invalidationReason))}</span>
                </div>`}
            </div>` : ''}

            <div class="sap-exec-grid">
                <div class="sap-exec-box">
                    <div class="sap-exec-box-title">1. Phân loại & Tuân thủ Cột 2026</div>
                    <div><strong>Tính chất:</strong> ${Utils.escapeHtml(urgLabel)}</div>
                    <div><strong>Nhóm bệnh:</strong> ${Utils.escapeHtml(pgLabel)}</div>
                    ${isCustomProc ? `
                    <div><strong>Kỹ thuật ngoài DM 309:</strong> ${Utils.escapeHtml(pcObj.customProcedureName || s.method || '—')}</div>
                    <div><strong>Hạng tự đề xuất:</strong> <code>${Utils.escapeHtml(this._formatRankCode(pcObj.proposedClass))}</code> · <strong>Hạng BCN xác minh:</strong> ${pcObj.verifiedClass ? `<span style="color:#15803d;font-weight:700;">✓ ${Utils.escapeHtml(this._formatRankCode(pcObj.verifiedClass))}</span>` : '<span style="color:#b45309;font-weight:700;">⏳ Chờ BCN xác minh (2 chạm bên dưới)</span>'}</div>
                    <div style="margin-top:6px;padding:8px;border-radius:8px;background:var(--surface-1,#f8fafc);border:1px dashed var(--border-default);display:flex;flex-direction:column;gap:6px;">
                        <div style="font-size:12.5px;font-weight:700;color:var(--text-heading);">BCN xác minh hạng kỹ thuật chính thức (2 chạm):</div>
                        <div class="sap-chip-group">
                            ${SAP_PROPOSED_CLASS_CHIPS.filter(x => x.value !== 'unclassified').map(rk => `
                            <button type="button" class="sap-chip ${selVerClass === rk.value ? 'sap-chip--selected' : ''}"
                                onclick="SurgeryApprovalPage.setBcnVerifiedClassDraft(${s.id}, 'verifiedClass', '${rk.value}')">${Utils.escapeHtml(rk.label)}</button>`).join('')}
                        </div>
                        <div class="sap-chip-group">
                            ${SAP_VERIFIED_BASIS_CHIPS.map(bs => `
                            <button type="button" class="sap-chip ${selVerBasis === bs.value ? 'sap-chip--selected' : ''}"
                                onclick="SurgeryApprovalPage.setBcnVerifiedClassDraft(${s.id}, 'verifiedBasisCode', '${bs.value}')">${Utils.escapeHtml(bs.label)}</button>`).join('')}
                        </div>
                        ${selVerBasis === 'other_note' ? `
                        <input type="text" class="sap-input" placeholder="Ghi rõ căn cứ xác minh hạng kỹ thuật (≥ 5 ký tự)..."
                            value="${Utils.escapeHtml(bcnDraft.verifiedBasisNote || pcObj.verifiedBasisNote || '')}"
                            onchange="SurgeryApprovalPage.setBcnVerifiedClassDraft(${s.id}, 'verifiedBasisNote', this.value)">` : ''}
                        <div>
                            <button type="button" class="sap-btn sap-btn--primary" onclick="SurgeryApprovalPage.verifyCustomProcedureClass(${s.id})">
                                ${this._ico('✓')} <span>Lưu xác minh hạng kỹ thuật</span>
                            </button>
                        </div>
                    </div>` : `
                    <div><strong>Kỹ thuật:</strong> [${Utils.escapeHtml(this._formatRankCode(pcObj.confirmedClass || pcObj.suggestedClass))}] ${Utils.escapeHtml(procName)}</div>`}
                    <div><strong>Xếp cột BS chính:</strong> Cột ${Utils.escapeHtml(this._formatColumnCode(colObj.surgeonBaseColumn2026))} — <strong>${
                        colObj.systemCheck === 'over_column'
                            ? `⛔ Vượt cột (${Utils.escapeHtml(colObj.overColumnRef || 'cấm vượt cột đối với ca chương trình')})`
                            : (isExtSurgeon
                                ? '🤝 PTV ngoài khoa (BCN đối chiếu quyền mổ)'
                                : (colObj.systemCheck === 'ambiguous_procedure_class'
                                    ? '⚠️ Kỹ thuật chờ xác minh hạng'
                                    : (colObj.systemCheck === 'robot_certification_required'
                                        ? '⛔ Chưa có chứng nhận PTV Robot'
                                        : '✓ Đúng cột')))
                    }</strong></div>
                    ${isExtSurgeon ? `
                    <div style="margin-top:4px;">
                        <button type="button" class="sap-chip ${extPrivChecked ? 'sap-chip--selected' : ''}"
                            onclick="SurgeryApprovalPage.setBcnVerifiedClassDraft(${s.id}, 'externalPrivilegeConfirmed', ${!extPrivChecked})">
                            ${this._ico(extPrivChecked ? '✓' : '☐')} <span>Đã đối chiếu quyền mổ PTV ngoài khoa</span>
                        </button>
                    </div>` : ''}
                </div>

                <div class="sap-exec-box">
                    <div class="sap-exec-box-title">2. Tiền sử toàn diện, Kháng đông & Vật tư</div>
                    ${(() => {
                        const al = chips.allergyHistory || {};
                        const sh = chips.surgicalHistory || {};
                        const soc = chips.socialHabits || {};
                        const inlineBadges = [];
                        if (al.confirmed && al.status === 'present') {
                            const det = String(al.allergenDetail || '').trim();
                            if (al.reactionSeverity === 'severe_anaphylaxis') {
                                inlineBadges.push(`<span class="sap-risk-pill sap-risk-pill--danger">${this._ico('🚨')} <span>Phản vệ nặng${det ? `: ${Utils.escapeHtml(det)}` : ''}</span></span>`);
                            } else if ((al.allergenGroups || []).includes('drug')) {
                                inlineBadges.push(`<span class="sap-risk-pill sap-risk-pill--danger">${this._ico('💊')} <span>Dị ứng thuốc${det ? `: ${Utils.escapeHtml(det)}` : ''}</span></span>`);
                            }
                        }
                        if (sh.confirmed && sh.status === 'present' && (sh.categories || []).includes('prior_anesthesia_or_transfusion_event')) {
                            inlineBadges.push(`<span class="sap-risk-pill sap-risk-pill--warn">${this._ico('⚠️')} <span>Tai biến GMHS / truyền máu cũ</span></span>`);
                        }
                        if (soc.confirmed && soc.alcoholUse === 'dependent') {
                            inlineBadges.push(`<span class="sap-risk-pill sap-risk-pill--warn">${this._ico('⚠️')} <span>Nghiện / lệ thuộc rượu</span></span>`);
                        }
                        if (soc.confirmed && soc.substanceAbuse?.status === 'yes') {
                            inlineBadges.push(`<span class="sap-risk-pill sap-risk-pill--warn">${this._ico('⚠️')} <span>Chất gây nghiện (+)</span></span>`);
                        }
                        const lapOpenWarn = sh.confirmed && sh.status === 'present' && sh.abdominalScarType === 'open_laparotomy_scar' && ['noisoi', 'robot'].includes(s.approachType);
                        return `
                        ${inlineBadges.length > 0 ? `<div class="sap-exec-inline-alerts">${inlineBadges.join('')}</div>` : ''}
                        ${lapOpenWarn ? `<div class="sap-exec-scar-note">${this._ico('🩹')} <strong>Lưu ý ngoại khoa:</strong> ${s.approachType === 'robot' ? 'Phẫu thuật Robot' : 'Phẫu thuật Nội soi'} trên nền <strong>sẹo mổ mở cũ</strong> (lưu ý vị trí đặt trocar đầu tiên & gỡ dính).</div>` : ''}
                        `;
                    })()}
                    <div><strong>Nội khoa:</strong> ${Utils.escapeHtml(this._formatComorbiditiesSummary(chips.comorbidities))}</div>
                    <div><strong>Ngoại khoa / vô cảm:</strong> ${Utils.escapeHtml(this._formatSurgicalHistorySummary(chips.surgicalHistory))}</div>
                    <div><strong>Dị ứng:</strong> ${Utils.escapeHtml(this._formatAllergyHistorySummary(chips.allergyHistory))}</div>
                    <div><strong>Thói quen:</strong> ${Utils.escapeHtml(this._formatSocialHabitsSummary(chips.socialHabits))}</div>
                    <div><strong>Chống huyết khối:</strong> ${Utils.escapeHtml(this._formatAntithromboticSummary(chips.antithromboticPlan))}</div>
                    <div><strong>Máu & thiết bị:</strong> ${Utils.escapeHtml((chips.bloodAndDevices?.values || []).map(v => SAP_BLOOD_DEVICES.find(b => b.value === v)?.label || v).join(', ') || 'Chưa xác nhận')}</div>
                    <div><strong>Kế hoạch HMNT:</strong> ${Utils.escapeHtml(SAP_STOMA_PLANS.find(p => p.value === chips.stomaPlan?.value)?.label || 'Chưa xác nhận')}</div>
                </div>

                <div class="sap-exec-box">
                    <div class="sap-exec-box-title">3. Chuyên khoa & Mục Bất thường</div>
                    ${ctxLines.map(ln => `<div>${Utils.escapeHtml(ln)}</div>`).join('')}
                    ${abnItems.length > 0 ? abnItems.map(a => `
                    <div style="margin-top:4px;padding:6px 8px;border-radius:6px;background:var(--surface-1);border-left:3px solid #DC9536;">
                        <strong>⚠️ ${Utils.escapeHtml(a.title)}:</strong> ${Utils.escapeHtml(a.note)}
                    </div>`).join('') : `<div><strong>Bảng kiểm tiền phẫu:</strong> ✓ Không có mục bất thường ngoài chuẩn</div>`}
                </div>

                <div class="sap-exec-box">
                    <div class="sap-exec-box-title">4. Trách nhiệm Chuẩn bị & Xác nhận</div>
                    <div class="sap-contrib-summary">
                        <span><strong>Chuẩn bị & Trình:</strong> ${Utils.escapeHtml(subByStaff)}${uniqueOtherContribs.length > 0 ? ` <span class="sap-tag">(+${uniqueOtherContribs.length} BS tham gia chuẩn bị)</span>` : ''}</span>
                        <button type="button" class="sap-btn sap-btn--ghost" style="padding:3px 8px;min-height:32px;font-size:12.5px;"
                            onclick="SurgeryApprovalPage.toggleContributorDetails(${s.id})" aria-expanded="${isContribOpen}">
                            <span>${isContribOpen ? '▴ Thu gọn' : '▾ Xem chi tiết'}</span>
                        </button>
                    </div>
                    ${isContribOpen ? `
                    <div class="sap-contrib-list" role="list" aria-label="Danh sách bác sĩ tham gia chuẩn bị theo thời gian">
                        ${rawContribs.length > 0 ? rawContribs.map(c => {
                            const fullLabel = c.fullTitleName || `${c.title ? c.title + ' ' : ''}${c.name || getFullDoctorTitleName(c.staffId)}`;
                            const roleMap = { trainee_preparer: 'HV chuẩn bị', attending_verifier: 'BS chính xác nhận', submitter: 'BS trình duyệt', bcn_reviewer: 'BCN rà soát' };
                            const rolesTxt = (c.roles || []).map(r => roleMap[r] || r).join(' · ');
                            const timeTxt = String(c.lastTouchedAt || c.firstTouchedAt || '').replace('T', ' ').slice(0, 16);
                            return `<div class="sap-contrib-line" role="listitem">
                                <strong>${Utils.escapeHtml(fullLabel)}</strong>
                                <span style="font-size:12px;color:var(--text-muted);">${Utils.escapeHtml([rolesTxt, timeTxt].filter(Boolean).join(' · '))}</span>
                            </div>`;
                        }).join('') : `<div class="sap-contrib-line"><strong>${Utils.escapeHtml(subByStaff)}</strong></div>`}
                    </div>` : ''}
                    ${app.submittedSnapshot?.proxySubmitterType ? `<div><strong>Trình thay BS mổ chính:</strong> ${Utils.escapeHtml(app.submittedSnapshot.proxySubmitterType === 'assist_surgeon_1' ? 'BS phụ mổ 1 trên lịch mổ' : 'BS chính khu vực POD')} (${Utils.escapeHtml(SAP_PROXY_REASON_CHIPS.find(x => x.value === app.submittedSnapshot.proxyReasonChip)?.label || app.submittedSnapshot.actingForMainSurgeonReason || '')})</div>` : ''}
                    ${app.approvalMode === 'self_approval_main_surgeon' ? `<div><strong>Chế độ phê duyệt:</strong> <span class="sap-tag">Trưởng khoa / Phó TK ủy quyền tự duyệt ca mình mổ chính</span></div>` : ''}
                    <div><strong>Phim gốc & Cam kết PT:</strong> ${SAP_ATTENDING_IDS.has(Number(ck['CK-04']?.verifiedByStaffId)) && SAP_ATTENDING_IDS.has(Number(ck['CK-08']?.verifiedByStaffId)) ? '✓ BS chính đã xác nhận đủ' : '⚠️ Chưa xác nhận đủ'}</div>
                    ${preappBy ? `<div><strong>Tiền duyệt:</strong> ✓ ${Utils.escapeHtml(preappBy)} ${app.preapprovedSnapshot?.note ? `(${Utils.escapeHtml(app.preapprovedSnapshot.note)})` : ''}</div>` : ''}
                    ${app.lateReason ? `<div><strong>Lý do trình trễ:</strong> ${Utils.escapeHtml(app.lateReason)}</div>` : ''}
                </div>
            </div>

            ${needDeputyEmergencyBackup ? `
            <div class="sap-exec-box" style="border-color:#EB4848;">
                <label for="sap-em-backup-reason" style="font-weight:700;color:var(--text-heading);">Lý do Phó Trưởng khoa xác nhận dự phòng ngoại lệ cấp cứu (khi chưa có ủy quyền thường quy):</label>
                <input id="sap-em-backup-reason" type="text" class="sap-input" placeholder="Ví dụ: Cấp cứu tối khẩn chưa liên lạc được Trưởng khoa, xác nhận không chậm xử trí lâm sàng...">
            </div>` : ''}

            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <input id="sap-bcn-note" type="text" class="sap-input" style="flex:1 1 260px;"
                    aria-label="Ghi chú phê duyệt của Ban Chủ nhiệm (tùy chọn)"
                    placeholder="Ghi chú ngắn của BCN khi Tiền duyệt / Phê duyệt (tùy chọn)...">
            </div>
        </section>`;
    },

    _humanizeInvalidationReason(reason) {
        const raw = String(reason || '').trim();
        if (!raw) return 'Cập nhật thông tin chuyên môn sau khi ca đã được phê duyệt';
        const map = {
            date: 'Ngày mổ dự kiến',
            method: 'Phương pháp phẫu thuật',
            diagnosis: 'Chẩn đoán trước mổ',
            mainSurgeon: 'Bác sĩ mổ chính',
            approachType: 'Đường tiếp cận phẫu thuật (Mổ mở / Nội soi / Robot)',
            surgeryType: 'Phân loại mổ chương trình / cấp cứu',
            clinical_tier_a_modified_in_draft: 'Điều chỉnh phân loại lâm sàng, thuốc chống huyết khối hoặc bảng kiểm tiền phẫu'
        };
        if (raw.startsWith('schedule_core_fields_changed:')) {
            const fields = raw.split(':')[1].split(',').map(k => map[k.trim()] || k.trim()).join(', ');
            return `Đã thay đổi trên Lịch mổ: ${fields}`;
        }
        return (map[raw] || raw)
            .replace(/\bTier A\b/gi, 'trọng yếu')
            .replace(/\(date,/gi, '(ngày mổ,');
    },

    _computeReapprovalDiffRows(s) {
        const rows = [];
        const prev = this._getCachedApprovedSnapshot(s.id);
        if (prev) {
            const curComorb = this._formatComorbiditiesSummary(s.clinicalChips?.comorbidities);
            const curSh = this._formatSurgicalHistorySummary(s.clinicalChips?.surgicalHistory);
            const curAl = this._formatAllergyHistorySummary(s.clinicalChips?.allergyHistory);
            const curSoc = this._formatSocialHabitsSummary(s.clinicalChips?.socialHabits);
            const curAnti = this._formatAntithromboticSummary(s.clinicalChips?.antithromboticPlan);
            const curPg = s.clinicalClassification?.pathologyGroup?.confirmedValue || '';
            const curCat = s.clinicalClassification?.procedureClass?.confirmedCatalogEntryId || '';
            const curUrg = s.clinicalClassification?.urgencyLevel || 'elective';
            const curStoma = s.clinicalChips?.stomaPlan?.value || '';

            if ((prev.date || '') !== (s.date || '')) {
                rows.push({ field: 'Ngày mổ', oldVal: prev.date || '—', newVal: s.date || '—' });
            }
            if (Number(prev.mainSurgeon || 0) !== Number(s.mainSurgeon || 0)) {
                rows.push({
                    field: 'Bác sĩ mổ chính',
                    oldVal: Utils.getStaffName(prev.mainSurgeon) || '—',
                    newVal: Utils.getStaffName(s.mainSurgeon) || '—'
                });
            }
            if ((prev.method || '') !== (s.method || '')) {
                rows.push({ field: 'Phương pháp mổ', oldVal: prev.method || '—', newVal: s.method || '—' });
            }
            if ((prev.diagnosis || '') !== (s.diagnosis || '')) {
                rows.push({ field: 'Chẩn đoán', oldVal: prev.diagnosis || '—', newVal: s.diagnosis || '—' });
            }
            if (prev.urgencyLevel && prev.urgencyLevel !== curUrg) {
                rows.push({
                    field: 'Tính khẩn',
                    oldVal: SAP_URGENCY_OPTIONS.find(u => u.value === prev.urgencyLevel)?.shortLabel || prev.urgencyLevel,
                    newVal: SAP_URGENCY_OPTIONS.find(u => u.value === curUrg)?.shortLabel || curUrg
                });
            }
            if (prev.pathologyGroup && prev.pathologyGroup !== curPg) {
                rows.push({
                    field: 'Nhóm bệnh lý',
                    oldVal: SAP_PATHOLOGY_GROUPS.find(g => g.value === prev.pathologyGroup)?.shortLabel || prev.pathologyGroup,
                    newVal: SAP_PATHOLOGY_GROUPS.find(g => g.value === curPg)?.shortLabel || curPg
                });
            }
            if (prev.catalogEntryId && prev.catalogEntryId !== curCat) {
                const procs = this._catalogData?.procedures || [];
                rows.push({
                    field: 'Kỹ thuật Danh mục DVKT BVBD',
                    oldVal: procs.find(p => p.id === prev.catalogEntryId)?.name || prev.catalogEntryId,
                    newVal: procs.find(p => p.id === curCat)?.name || curCat
                });
            }
            if (prev.comorbiditiesSummary && prev.comorbiditiesSummary !== curComorb) {
                rows.push({ field: 'Tiền sử nội khoa', oldVal: prev.comorbiditiesSummary, newVal: curComorb });
            }
            if (prev.surgicalHistorySummary && prev.surgicalHistorySummary !== curSh) {
                rows.push({ field: 'Tiền sử ngoại khoa / vô cảm', oldVal: prev.surgicalHistorySummary, newVal: curSh });
            }
            if (prev.allergyHistorySummary && prev.allergyHistorySummary !== curAl) {
                rows.push({ field: 'Tiền sử dị ứng', oldVal: prev.allergyHistorySummary, newVal: curAl });
            }
            if (prev.socialHabitsSummary && prev.socialHabitsSummary !== curSoc) {
                rows.push({ field: 'Thói quen sinh hoạt', oldVal: prev.socialHabitsSummary, newVal: curSoc });
            }
            if (prev.antithromboticSummary && prev.antithromboticSummary !== curAnti) {
                rows.push({ field: 'Chống huyết khối', oldVal: prev.antithromboticSummary, newVal: curAnti });
            }
            if (prev.stomaPlan && prev.stomaPlan !== curStoma) {
                rows.push({
                    field: 'Kế hoạch HMNT',
                    oldVal: SAP_STOMA_PLANS.find(p => p.value === prev.stomaPlan)?.label || prev.stomaPlan,
                    newVal: SAP_STOMA_PLANS.find(p => p.value === curStoma)?.label || curStoma
                });
            }
        }
        if (rows.length === 0 && s.approval?.invalidationReason) {
            rows.push({
                field: 'Nội dung cập nhật sau duyệt',
                oldVal: `Bản đã duyệt trước đó`,
                newVal: this._humanizeInvalidationReason(s.approval.invalidationReason)
            });
        }
        return rows;
    },

    // ── Action Sub-Drawers (Return, Emergency Exception, Hold, Release Hold, Revoke, Submit Extra) ──
    toggleActionDrawer(sid, kind) {
        this._moreActionsOpen = false;
        this._activeActionDrawer = this._activeActionDrawer === kind ? null : kind;
        this._refreshOpenModal(sid);
    },

    toggleMoreActionsMenu(sid) {
        this._moreActionsOpen = !this._moreActionsOpen;
        this._refreshOpenModal(sid);
    },

    toggleReturnChip(sid, chipText) {
        const idx = this._returnChipDraft.indexOf(chipText);
        if (idx >= 0) this._returnChipDraft.splice(idx, 1);
        else this._returnChipDraft.push(chipText);
        this._refreshOpenModal(sid);
    },

    _renderActionSubDrawer(s, actor) {
        const kind = this._activeActionDrawer;
        if (kind === 'return') {
            return `
            <div class="sap-section" style="border:2px solid #AC011A;" id="sap-subdrawer-return">
                <div class="sap-section-header">
                    <h4 class="sap-section-title">${this._ico('↩️')} Yêu cầu bổ sung hồ sơ (Trả về cho BS mổ chính & HV)</h4>
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, null)">Đóng</button>
                </div>
                <div class="sap-filter-sub-label">Chọn nhanh các điểm cần bổ sung (sẽ tự động tô đỏ trường tương ứng khi BS chính mở lại):</div>
                <div class="sap-chip-group">
                    ${SAP_RETURN_FEEDBACK_CHIPS.map(ch => `
                    <button type="button" class="sap-chip ${this._returnChipDraft.includes(ch) ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.toggleReturnChip(${s.id}, '${Utils.escapeHtml(ch)}')">${Utils.escapeHtml(ch)}</button>`).join('')}
                </div>
                <input id="sap-return-note" type="text" class="sap-input" placeholder="Ghi chú hướng dẫn cụ thể của BCN (bắt buộc nếu chọn 'Khác')...">
                <div style="display:flex;justify-content:flex-end;gap:8px;">
                    <button type="button" class="sap-btn sap-btn--danger" onclick="SurgeryApprovalPage.submitBcnReturn(${s.id})">
                        ${this._ico('↩️')} <span>Xác nhận trả về bổ sung</span>
                    </button>
                </div>
            </div>`;
        }

        if (kind === 'emergency') {
            const nowStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ');
            const ownerCur = this._emOwnerDraft || Number(s.mainSurgeon || actor.staffId || 4);
            return `
            <div class="sap-section" style="border:2px solid #AC011A;" id="sap-subdrawer-emergency">
                <div class="sap-section-header">
                    <h4 class="sap-section-title">${this._ico('⚡')} Kích hoạt Cổng Ngoại lệ Cấp cứu (Không làm chậm xử trí lâm sàng)</h4>
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, null)">Đóng</button>
                </div>
                <input id="sap-em-reason" type="text" class="sap-input" placeholder="Chỉ định mổ cấp cứu / đe dọa tính mạng (tối thiểu 10 ký tự)...">
                <div class="sap-filter-sub-label">Lãnh đạo BCN đã báo cáo trực tiếp / điện thoại:</div>
                <div class="sap-chip-group">
                    <button type="button" class="sap-chip ${this._emLeaderDraft === 1 ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage._emLeaderDraft=1;SurgeryApprovalPage._refreshOpenModal(${s.id});">TS. BSCKII. Nguyễn Phú Hữu (Trưởng khoa)</button>
                    <button type="button" class="sap-chip ${this._emLeaderDraft === 2 ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage._emLeaderDraft=2;SurgeryApprovalPage._refreshOpenModal(${s.id});">BSCKII. Vũ Khương An (Phó Trưởng khoa)</button>
                </div>
                <div class="sap-filter-sub-label">Kênh báo cáo hội chẩn:</div>
                <div class="sap-chip-group">
                    ${[
                        { v: 'phone', l: 'Điện thoại trực tiếp' },
                        { v: 'in_person', l: 'Báo cáo trực tiếp tại viện' },
                        { v: 'zalo_duty', l: 'Tin nhắn trực BCN' }
                    ].map(c => `<button type="button" class="sap-chip ${this._emChannelDraft === c.v ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage._emChannelDraft='${c.v}';SurgeryApprovalPage._refreshOpenModal(${s.id});">${c.l}</button>`).join('')}
                </div>
                <input id="sap-em-time" type="text" class="sap-input" value="${nowStr}" aria-label="Thời điểm hội chẩn cấp cứu">
                <div class="sap-filter-sub-label">BS chính chịu trách nhiệm hoàn tất hồ sơ sau mổ:</div>
                <div class="sap-chip-group">
                    ${Array.from(SAP_ATTENDING_IDS).map(aid => `<button type="button" class="sap-chip ${ownerCur === aid ? 'sap-chip--selected' : ''}" onclick="SurgeryApprovalPage._emOwnerDraft=${aid};SurgeryApprovalPage._refreshOpenModal(${s.id});">${Utils.escapeHtml(Utils.getStaffName(aid) || `#${aid}`)}</button>`).join('')}
                </div>
                <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="sap-btn sap-btn--danger" onclick="SurgeryApprovalPage.submitEmergencyException(${s.id})">
                        ${this._ico('⚡')} <span>Ghi nhận Ngoại lệ Cấp cứu</span>
                    </button>
                </div>
            </div>`;
        }

        if (kind === 'hold') {
            return `
            <div class="sap-section" style="border:2px solid #7E4F00;" id="sap-subdrawer-hold">
                <div class="sap-section-header">
                    <h4 class="sap-section-title">${this._ico('⏸️')} Đặt Tạm hoãn tại khoa sau khi duyệt</h4>
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, null)">Đóng</button>
                </div>
                <div class="sap-chip-group">
                    ${SAP_HOLD_CATEGORIES.map(c => `<button type="button" class="sap-chip ${this._holdCatDraft === c.value ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage._holdCatDraft='${c.value}';SurgeryApprovalPage._refreshOpenModal(${s.id});">${Utils.escapeHtml(c.label)}</button>`).join('')}
                </div>
                <input id="sap-hold-reason" type="text" class="sap-input" placeholder="Nhập lý do tạm hoãn cụ thể (tối thiểu 10 ký tự)...">
                <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="sap-btn sap-btn--warning" onclick="SurgeryApprovalPage.submitHoldPostApproval(${s.id})">
                        ${this._ico('⏸️')} <span>Xác nhận Tạm hoãn</span>
                    </button>
                </div>
            </div>`;
        }

        if (kind === 'release_hold') {
            return `
            <div class="sap-section" style="border:2px solid #316A20;" id="sap-subdrawer-release">
                <div class="sap-section-header">
                    <h4 class="sap-section-title">${this._ico('▶️')} Gỡ Tạm hoãn & Khôi phục duyệt tại khoa</h4>
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, null)">Đóng</button>
                </div>
                <input id="sap-release-note" type="text" class="sap-input" placeholder="Ghi chú xác nhận đủ điều kiện an toàn mở lại ca mổ (tối thiểu 5 ký tự)...">
                <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="sap-btn sap-btn--success" onclick="SurgeryApprovalPage.submitReleaseHold(${s.id})">
                        ${this._ico('✅')} <span>Xác nhận Gỡ tạm hoãn</span>
                    </button>
                </div>
            </div>`;
        }

        if (kind === 'revoke') {
            return `
            <div class="sap-section" style="border:2px solid #AC011A;" id="sap-subdrawer-revoke">
                <div class="sap-section-header">
                    <h4 class="sap-section-title">${this._ico('🚫')} Thu hồi phê duyệt tại khoa</h4>
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, null)">Đóng</button>
                </div>
                <input id="sap-revoke-reason" type="text" class="sap-input" placeholder="Nhập lý do thu hồi phê duyệt (tối thiểu 5 ký tự)...">
                <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="sap-btn sap-btn--danger" onclick="SurgeryApprovalPage.submitRevokeApproval(${s.id})">
                        ${this._ico('🚫')} <span>Xác nhận Thu hồi duyệt</span>
                    </button>
                </div>
            </div>`;
        }

        if (kind === 'submit_extra') {
            const sla = this._computeSlaDisplay(s, this.getConfig());
            const needLate = sla.isOverdue;
            const needActing = !SAP_BCN_IDS.has(actor.staffId) && Number(actor.staffId) !== Number(s.mainSurgeon) && Number(actor.staffId) !== Number(s.coordinatingAttendingStaffId);
            const curProxyChip = this._proxyChipDraft || 'main_surgeon_in_or';
            return `
            <div class="sap-section" style="border:2px solid #1D2357;" id="sap-subdrawer-submit-extra">
                <div class="sap-section-header">
                    <h4 class="sap-section-title">${this._ico('🚀')} Bổ sung thông tin trước khi Trình duyệt</h4>
                    <button type="button" class="sap-btn sap-btn--ghost" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, null)">Đóng</button>
                </div>
                ${needLate ? `<input id="sap-late-reason" type="text" class="sap-input" value="${Utils.escapeHtml(s.approval?.lateReason || '')}" placeholder="Ca trình sau mốc 16:00 ngày N-2 — nhập lý do trình trễ hạn (≥ 5 ký tự)...">` : ''}
                ${needActing ? `
                <div>
                    <div class="sap-filter-sub-label" style="margin-bottom:4px;">Lý do trình thay BS mổ chính (chỉ dành cho BS phụ mổ 1 trên lịch mổ hoặc BS chính khu vực POD):</div>
                    <div class="sap-chip-group">
                        ${SAP_PROXY_REASON_CHIPS.map(pc => `
                        <button type="button" class="sap-chip ${curProxyChip === pc.value ? 'sap-chip--selected' : ''}"
                            onclick="SurgeryApprovalPage._proxyChipDraft='${pc.value}';SurgeryApprovalPage._refreshOpenModal(${s.id});">${Utils.escapeHtml(pc.label)}</button>`).join('')}
                    </div>
                    ${curProxyChip === 'other' ? `<input id="sap-acting-reason" type="text" class="sap-input" style="margin-top:6px;" placeholder="Ghi rõ lý do trình thay khác (≥ 5 ký tự)...">` : ''}
                </div>` : ''}
                <div style="display:flex;justify-content:flex-end;">
                    <button type="button" class="sap-btn sap-btn--primary" onclick="SurgeryApprovalPage.submitRoutineForApproval(${s.id}, true)">
                        ${this._ico('🚀')} <span>Hoàn tất Trình duyệt mổ</span>
                    </button>
                </div>
            </div>`;
        }
        return '';
    },

    // ── BƯỚC 2.9 & 3.4: Sticky Safe-Area Bottom Action Bar (1 Primary + 1 Secondary + "⋯" Overflow Menu) ──
    _renderStickyFooterHtml(s, cfg, actor, missing) {
        const st = s.approval?.status || 'draft_unsubmitted';
        const isTrainee = this._isTraineeActor(actor);
        const isAttending = this._isAttendingActor(actor);
        const isBcn = SAP_BCN_IDS.has(actor.staffId);
        const isChief = actor.staffId === SAP_CHIEF_ID;
        const isDeputy = actor.staffId === SAP_DEPUTY_ID;
        const hasDel = this._hasActiveDelegationForDeputy();
        const canSubmitThisCase = this._canActorSubmitCase(s, actor);
        const canHoldThisCase = this._canActorHoldCase(s, actor);

        // Overflow menu items ("⋯") — QĐ3: Ngoại lệ cấp cứu để đợt sau
        const moreItems = [];
        if (isTrainee && ['draft_unsubmitted', 'returned_for_revision', 'resubmit_required'].includes(st)) {
            moreItems.push({ label: '🩺 Báo BS chính xác nhận', fn: `SurgeryApprovalPage.requestAttendingVerify(${s.id})` });
        }
        if (canHoldThisCase && ['approved', 'approved_with_exception'].includes(st)) {
            moreItems.push({ label: '⏸️ Tạm hoãn tại khoa', fn: `SurgeryApprovalPage.toggleActionDrawer(${s.id}, 'hold')` });
        }
        if ((isChief || (isDeputy && hasDel)) && ['approved', 'approved_with_exception', 'post_approval_hold', 'preapproved'].includes(st)) {
            moreItems.push({ label: '🚫 Thu hồi duyệt khoa', fn: `SurgeryApprovalPage.toggleActionDrawer(${s.id}, 'revoke')` });
        }
        if (isBcn && this._bcnViewMode === 'summary') {
            moreItems.push({ label: '📝 Chỉnh sửa chi tiết 3 bước', fn: `SurgeryApprovalPage.setBcnViewMode(${s.id}, 'steps')` });
        }

        // Context-aware Primary & Secondary buttons
        let secondaryBtnHtml = `<button type="button" class="sap-btn" onclick="Modal.close()">Đóng</button>`;
        let primaryBtnHtml = '';

        const bcnReviewing = isBcn && this._bcnViewMode === 'summary' && ['submitted', 'preapproved', 'emergency_exception_pending_ack', 'reapproval_required', 'post_approval_hold'].includes(st);
        const nextCaseId = isBcn ? this._getNextPendingBcnCaseId(s.id, actor, cfg) : null;

        if (bcnReviewing) {
            if (st === 'post_approval_hold' && (isChief || (isDeputy && hasDel))) {
                primaryBtnHtml = `
                <button type="button" class="sap-btn sap-btn--success" id="sap-btn-primary-action" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, 'release_hold')">
                    ${this._ico('▶️')} <span>Gỡ Tạm hoãn</span>
                </button>`;
            } else {
                if (['submitted', 'preapproved', 'emergency_exception_pending_ack'].includes(st)) {
                    secondaryBtnHtml = `
                    <button type="button" class="sap-btn sap-btn--warning" id="sap-btn-bcn-return" onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, 'return')">
                        ${this._ico('↩️')} <span>Trả về ▾</span>
                    </button>`;
                }
                const canFinalApprove = isChief || (isDeputy && (hasDel || st === 'emergency_exception_pending_ack'));
                const actionLabel = st === 'emergency_exception_pending_ack'
                    ? 'Xác nhận Ngoại lệ'
                    : (canFinalApprove ? (st === 'reapproval_required' ? 'Duyệt lại' : 'Duyệt') : 'Tiền duyệt');
                primaryBtnHtml = `
                <button type="button" class="sap-btn sap-btn--success" id="sap-btn-primary-action"
                    onclick="SurgeryApprovalPage.handleBcnPrimaryDecision(${s.id}, false)">
                    ${this._ico(canFinalApprove ? '✅' : '☑️')} <span>${actionLabel}</span>
                </button>
                ${nextCaseId ? `
                <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-approve-next"
                    onclick="SurgeryApprovalPage.handleBcnPrimaryDecision(${s.id}, true)">
                    ${this._ico('⏭️')} <span>${actionLabel} & mở ca kế tiếp</span>
                </button>` : ''}`;
            }
        } else if (isTrainee) {
            if (missing.length > 0) {
                primaryBtnHtml = `
                <button type="button" class="sap-btn sap-btn--incomplete" id="sap-btn-primary-action"
                    onclick="SurgeryApprovalPage.jumpToFirstMissing(${s.id})">
                    ${this._ico('🩺')} <span>Gửi BS chính (còn ${missing.length} mục)</span>
                </button>`;
            } else {
                primaryBtnHtml = `
                <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-primary-action"
                    onclick="SurgeryApprovalPage.requestAttendingVerify(${s.id})">
                    ${this._ico('🩺')} <span>Gửi BS chính xác nhận</span>
                </button>`;
            }
        } else if ((isAttending || isBcn) && !['approved', 'approved_with_exception', 'post_approval_hold'].includes(st)) {
            if (!canSubmitThisCase) {
                primaryBtnHtml = `
                <button type="button" class="sap-btn" id="sap-btn-primary-action" disabled title="Chỉ PTV chính, BS phụ mổ 1 trên lịch mổ hoặc BS chính cùng khu vực POD mới có quyền trình ca này">
                    ${this._ico('🔒')} <span>Chỉ PTV chính / Phụ 1 / BS cùng POD trình</span>
                </button>`;
            } else if (missing.length > 0) {
                primaryBtnHtml = `
                <button type="button" class="sap-btn sap-btn--incomplete" id="sap-btn-primary-action"
                    onclick="SurgeryApprovalPage.jumpToFirstMissing(${s.id})">
                    ${this._ico('🚀')} <span>Trình duyệt (còn ${missing.length} mục)</span>
                </button>`;
            } else {
                primaryBtnHtml = `
                <button type="button" class="sap-btn sap-btn--primary" id="sap-btn-primary-action"
                    onclick="SurgeryApprovalPage.submitRoutineForApproval(${s.id}, false)">
                    ${this._ico('🚀')} <span>Trình duyệt</span>
                </button>`;
            }
        } else if (canHoldThisCase && st === 'approved') {
            primaryBtnHtml = `
            <button type="button" class="sap-btn sap-btn--warning" id="sap-btn-primary-action"
                onclick="SurgeryApprovalPage.toggleActionDrawer(${s.id}, 'hold')">
                ${this._ico('⏸️')} <span>Tạm hoãn tại khoa</span>
            </button>`;
        }

        return `
        <footer class="sap-sticky-footer">
            <div class="sap-footer-left">
                ${moreItems.length > 0 ? `
                <div class="sap-more-wrap">
                    <button type="button" class="sap-btn" id="sap-btn-more-menu" aria-label="Thao tác khác" aria-expanded="${this._moreActionsOpen}"
                        onclick="SurgeryApprovalPage.toggleMoreActionsMenu(${s.id})">
                        <span aria-hidden="true">⋯</span> <span>Khác</span>
                    </button>
                    ${this._moreActionsOpen ? `
                    <div class="sap-more-menu" role="menu">
                        ${moreItems.map(mi => {
                            const p = this._splitLeadingEmoji(mi.label);
                            return `<button type="button" role="menuitem" class="sap-btn sap-btn--ghost" onclick="${mi.fn}">
                                ${p.icon ? this._ico(p.icon) : ''} <span>${Utils.escapeHtml(p.text)}</span>
                            </button>`;
                        }).join('')}
                    </div>` : ''}
                </div>` : ''}
                ${secondaryBtnHtml}
            </div>
            <div class="sap-footer-right">
                ${primaryBtnHtml}
            </div>
        </footer>`;
    },

    _getNextPendingBcnCaseId(currentSid, actor, cfg) {
        const hasDel = this._hasActiveDelegationForDeputy();
        const list = this._getEligibleSurgeries(cfg).filter(s => {
            if (!s || Number(s.id) === Number(currentSid) || s.approachType === 'nsth') return false;
            const st = s.approval?.status || '';
            if (actor.staffId === SAP_CHIEF_ID) {
                return ['submitted', 'preapproved', 'reapproval_required', 'emergency_exception_pending_ack'].includes(st);
            }
            if (actor.staffId === SAP_DEPUTY_ID) {
                if (st === 'submitted' || st === 'emergency_exception_pending_ack' || st === 'reapproval_required') return true;
                if (hasDel && st === 'preapproved') return true;
            }
            return false;
        }).sort((a, b) => {
            const dCmp = (a.date || '').localeCompare(b.date || '');
            if (dCmp !== 0) return dCmp;
            const rA = this._computeCaseRiskFlags(a, cfg).length;
            const rB = this._computeCaseRiskFlags(b, cfg).length;
            if ((rB > 0) !== (rA > 0)) return rB - rA;
            return Number(a.id) - Number(b.id);
        });
        return list.length > 0 ? list[0].id : null;
    },

    jumpToFirstMissing(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const actor = this.getEffectiveActor(s);
        const missing = this._computeMissingRequirements(s, actor);
        if (missing.length === 0) return;
        this._lastGateErrors = missing.slice(0, 6);
        this.jumpToStep(sid, missing[0].step, missing[0].fieldId);
    },

    // ── Draft & Checklist Mutation Actions (100% Backend-Compatible, Zero Server Changes) ──
    async patchDraft(sid, draftPayload, silentToast = true) {
        const s = this._getCaseById(sid);
        if (!s) return null;
        this._isDraftDirty = true;
        this._pendingDraftPatch = draftPayload;
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/draft`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                ...draftPayload
            }, { allowSimulation: true });
            this._isDraftDirty = false;
            this._pendingDraftPatch = null;
            if (res && res.surgery) {
                this._lastGateErrors = null;
                this._syncSurgeryInStore(res.surgery);
                if (App.currentPage === 'surgery-approval') App.renderCurrentPage();
                this._refreshOpenModal(sid);
            }
            if (!silentToast) Toast.success('Đã lưu cập nhật hồ sơ');
            return res?.surgery || null;
        } catch (err) {
            this._handleMutationError(sid, err);
            return null;
        }
    },

    async toggleCustomOutsideCatalog(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const pcObj = s.clinicalClassification?.procedureClass || {};
        const curCustom = Boolean(pcObj.isCustomOutsideCatalog || pcObj.isCustomProcedure);
        if (!curCustom) {
            await this.patchDraft(sid, {
                clinicalClassification: {
                    procedureClass: {
                        isCustomOutsideCatalog: true,
                        customProcedureName: pcObj.customProcedureName || s.method || '',
                        customReasonChip: pcObj.customReasonChip || 'modified_technique',
                        proposedClass: pcObj.proposedClass || pcObj.suggestedClass || 'PT-II'
                    }
                }
            });
        } else {
            await this.patchDraft(sid, {
                clinicalClassification: {
                    procedureClass: {
                        isCustomOutsideCatalog: false,
                        confirmedCatalogEntryId: pcObj.confirmedCatalogEntryId || null
                    }
                }
            });
        }
    },

    setTnmTimingTab(sid, tab) {
        this._tnmTimingTab = tab === 'yc' ? 'yc' : 'c';
        this._refreshOpenModal(sid);
    },

    async confirmMyDirectExamItems(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        await this.patchDraft(sid, { bulkAction: 'confirm_my_direct_exam' }, false);
    },

    async toggleContributorDetails(sid) {
        if (!this._contribExpanded) this._contribExpanded = {};
        if (!this._contribCache) this._contribCache = {};
        const nextOpen = !this._contribExpanded[sid];
        this._contribExpanded[sid] = nextOpen;
        this._refreshOpenModal(sid);
        if (nextOpen) {
            try {
                const res = await this._api(`/api/surgery-approval/${sid}/attribution?limit=80`, 'GET', null, { allowSimulation: true });
                if (res) {
                    this._contribCache[sid] = res;
                    this._refreshOpenModal(sid);
                }
            } catch (_) {}
        }
    },

    setBcnVerifiedClassDraft(sid, field, val) {
        if (!this._bcnVerifyDraft) this._bcnVerifyDraft = {};
        if (!this._bcnVerifyDraft[sid]) this._bcnVerifyDraft[sid] = {};
        this._bcnVerifyDraft[sid][field] = val;
        this._refreshOpenModal(sid);
    },

    async verifyCustomProcedureClass(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const pcObj = s.clinicalClassification?.procedureClass || {};
        const draft = (this._bcnVerifyDraft && this._bcnVerifyDraft[sid]) || {};
        const vClass = draft.verifiedClass || pcObj.verifiedClass || pcObj.proposedClass || '';
        const vBasis = draft.verifiedBasisCode || pcObj.verifiedBasisCode || 'tt50_by_analogy';
        const vNote = draft.verifiedBasisNote || pcObj.verifiedBasisNote || '';
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/verify-procedure-class`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                verifiedClass: vClass,
                verifiedBasisCode: vBasis,
                verifiedBasisNote: vNote
            }, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            App.renderCurrentPage();
            this._refreshOpenModal(sid);
            Toast.success(`Đã xác minh chính thức hạng ${this._formatRankCode(vClass)}!`);
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    async patchChipWithSync(sid, chipPatch) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const actor = this.getEffectiveActor(s);
        const mergedChips = Object.assign({}, s.clinicalChips || {}, chipPatch);
        const ckPatch = this._buildSyncedStep2ChecklistPatch(s, actor, mergedChips);
        const payload = { clinicalChips: chipPatch };
        if (ckPatch) payload.preopChecklist = ckPatch;
        await this.patchDraft(sid, payload);
    },

    async selectPathologyGroup(sid, groupValue) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const curConf = s.clinicalClassification?.pathologyGroup?.confirmedValue;
        const hasCtx = Boolean(s.clinicalChips?.contextChips && Object.keys(s.clinicalChips.contextChips).length > 0);
        let groupChangeReason = '';
        if (curConf && curConf !== 'unknown' && curConf !== groupValue && hasCtx) {
            groupChangeReason = 'Điều chỉnh nhóm bệnh lý phù hợp chẩn đoán lâm sàng hiện tại';
        }
        const actor = this.getEffectiveActor(s);
        const payload = {
            clinicalClassification: {
                pathologyGroup: {
                    confirmedValue: groupValue,
                    ...(groupChangeReason ? { groupChangeReason } : {})
                }
            }
        };
        if (['benign_anorectal', 'benign_colorectal_abdominal'].includes(groupValue) && !SAP_TRAINEE_IDS.has(actor.staffId)) {
            payload.preopChecklist = { 'CK-05': { state: 'not_applicable' } };
        }
        await this.patchDraft(sid, payload);
    },

    _getFilteredCatalogProcedures(s) {
        const allProcs = this._catalogData?.procedures || [];
        const qNorm = this._normViSearch(this._catalogQuery);
        const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
        const appFilter = this._catalogApproachFilter || 'all';
        const rankFilter = this._catalogRankFilter || 'all';

        const matched = allProcs.filter(p => {
            if (appFilter !== 'all' && p.approachGroup !== appFilter) return false;
            if (rankFilter !== 'all' && p.rankCode !== rankFilter) return false;
            if (qTokens.length > 0) {
                const hay = p._searchNorm || this._normViSearch(`${p.name} ${p.rankLabel} ${p.approachLabel}`);
                for (const tk of qTokens) {
                    if (!hay.includes(tk)) return false;
                }
            }
            return true;
        });

        return { allProcs, matched, qNorm };
    },

    _renderCatalogOptionHtml(s, p, idx, pcObj) {
        const isSelected = pcObj.confirmedCatalogEntryId === p.id;
        return `
        <button type="button" class="sap-catalog-option ${isSelected ? 'is-selected' : ''}"
            onclick="SurgeryApprovalPage.selectCatalogEntry(${s.id}, '${p.id}', '${p.rankCode}')">
            <span class="sap-catalog-opt-name"><span class="sap-catalog-opt-idx">${idx}.</span> ${Utils.escapeHtml(p.name)}</span>
            <span class="sap-catalog-opt-badges">
                <span class="sap-tag sap-tag--subtle">${Utils.escapeHtml(p.approachLabel || (p.approachGroup === 'robot' ? 'Robot' : (p.approachGroup === 'noisoi' ? 'Nội soi' : 'Mổ mở')))}</span>
                <span class="sap-tag">${Utils.escapeHtml(p.rankLabel)}</span>
            </span>
        </button>`;
    },

    _renderCatalogBrowserBoxHtml(s) {
        const hasQuery = Boolean((this._catalogQuery || '').trim());
        if (!hasQuery && !this._catalogBrowseOpen) return '';

        const pcObj = s.clinicalClassification?.procedureClass || {};
        const { allProcs, matched, qNorm } = this._getFilteredCatalogProcedures(s);
        const totalCount = allProcs.length || 321;
        const robotCount = allProcs.filter(p => p.approachGroup === 'robot').length;
        const moCount = allProcs.filter(p => p.approachGroup === 'mo').length;
        const nsCount = allProcs.filter(p => p.approachGroup === 'noisoi').length;
        const appFilter = this._catalogApproachFilter || 'all';
        const rankFilter = this._catalogRankFilter || 'all';
        const hasActiveFilter = Boolean(qNorm || appFilter !== 'all' || rankFilter !== 'all');

        const approachChips = [
            { val: 'all', label: `Tất cả (${totalCount})` },
            { val: 'robot', label: `Robot (${robotCount})` },
            { val: 'mo', label: `Mổ mở (${moCount})` },
            { val: 'noisoi', label: `Nội soi (${nsCount})` }
        ];
        const rankChips = [
            { val: 'all', label: 'Mọi hạng' },
            { val: 'PT-ĐB', label: 'PT-ĐB' },
            { val: 'PT-I', label: 'PT-I' },
            { val: 'PT-II', label: 'PT-II' },
            { val: 'PT-III', label: 'PT-III' }
        ];

        let listBodyHtml = '';
        if (matched.length === 0) {
            listBodyHtml = `
            <div class="sap-catalog-empty">
                <div>Không tìm thấy kỹ thuật phù hợp${hasQuery ? ` với từ khóa <strong>"${Utils.escapeHtml(this._catalogQuery.trim())}"</strong>` : ''}.</div>
                <button type="button" class="sap-btn sap-btn--primary"
                    onclick="SurgeryApprovalPage.clearCatalogSearchAndBrowse(${s.id})">
                    Xem toàn bộ ${totalCount} kỹ thuật
                </button>
            </div>`;
        } else if (!qNorm && appFilter === 'all') {
            const preferRobot = s.approachType === 'robot';
            const preferNs = s.approachType === 'noisoi' || s.approachType === 'robot';
            const robotItems = matched.filter(p => p.approachGroup === 'robot');
            const nsItems = matched.filter(p => p.approachGroup === 'noisoi');
            const moItems = matched.filter(p => p.approachGroup === 'mo');
            const groups = preferRobot
                ? [
                    { key: 'robot', title: 'Phẫu thuật Robot Hinotori', items: robotItems },
                    { key: 'noisoi', title: 'Phẫu thuật Nội soi / Robot', items: nsItems },
                    { key: 'mo', title: 'Phẫu thuật Mở', items: moItems }
                ]
                : (preferNs
                    ? [
                        { key: 'noisoi', title: 'Phẫu thuật Nội soi / Robot', items: nsItems },
                        { key: 'robot', title: 'Phẫu thuật Robot Hinotori', items: robotItems },
                        { key: 'mo', title: 'Phẫu thuật Mở', items: moItems }
                    ]
                    : [
                        { key: 'mo', title: 'Phẫu thuật Mở', items: moItems },
                        { key: 'noisoi', title: 'Phẫu thuật Nội soi / Robot', items: nsItems },
                        { key: 'robot', title: 'Phẫu thuật Robot Hinotori', items: robotItems }
                    ]);
            let runningIdx = 0;
            listBodyHtml = `
            <div class="sap-catalog-results sap-catalog-results--browse" role="listbox" aria-label="Danh sách ${totalCount} kỹ thuật phẫu thuật">
                ${groups.filter(g => g.items.length > 0).map(g => `
                    <div class="sap-catalog-group-header">${Utils.escapeHtml(g.title)} (${g.items.length} kỹ thuật)</div>
                    ${g.items.map(p => {
                        runningIdx += 1;
                        return this._renderCatalogOptionHtml(s, p, runningIdx, pcObj);
                    }).join('')}
                `).join('')}
            </div>`;
        } else {
            listBodyHtml = `
            <div class="sap-catalog-results sap-catalog-results--browse" role="listbox" aria-label="Danh sách kỹ thuật phẫu thuật">
                ${matched.map((p, i) => this._renderCatalogOptionHtml(s, p, i + 1, pcObj)).join('')}
            </div>`;
        }

        return `
        <div class="sap-catalog-browser" id="sap-catalog-browser-panel">
            <div class="sap-catalog-browser-toolbar">
                <div class="sap-chip-group" role="group" aria-label="Lọc theo đường tiếp cận phẫu thuật">
                    ${approachChips.map(c => `
                    <button type="button" class="sap-chip ${appFilter === c.val ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.setCatalogBrowseFilter(${s.id}, 'approach', '${c.val}')">
                        <span>${Utils.escapeHtml(c.label)}</span>
                    </button>`).join('')}
                </div>
                <div class="sap-chip-group" role="group" aria-label="Lọc theo phân hạng phẫu thuật">
                    ${rankChips.map(c => `
                    <button type="button" class="sap-chip ${rankFilter === c.val ? 'sap-chip--selected' : ''}"
                        onclick="SurgeryApprovalPage.setCatalogBrowseFilter(${s.id}, 'rank', '${c.val}')">
                        <span>${Utils.escapeHtml(c.label)}</span>
                    </button>`).join('')}
                </div>
            </div>
            <div class="sap-catalog-browser-meta">
                <span>Hiển thị <strong>${matched.length}</strong> / ${totalCount} kỹ thuật · Cuộn dọc để chọn</span>
                <div class="sap-catalog-browser-meta-actions">
                    ${hasActiveFilter ? `
                    <button type="button" class="sap-btn sap-btn--ghost"
                        onclick="SurgeryApprovalPage.clearCatalogSearchAndBrowse(${s.id})">Đặt lại lọc</button>` : ''}
                    <button type="button" class="sap-btn sap-btn--ghost"
                        onclick="SurgeryApprovalPage.closeCatalogBrowser(${s.id})">Thu gọn ▴</button>
                </div>
            </div>
            ${listBodyHtml}
        </div>`;
    },

    _syncCatalogBrowserDom(sid, scrollSelectedIntoView = false) {
        const s = this._getCaseById(sid);
        const box = document.getElementById('sap-catalog-results-box');
        if (!s || !box) return;
        box.innerHTML = this._renderCatalogBrowserBoxHtml(s);

        const toggleBtn = document.getElementById('sap-btn-toggle-catalog-browse');
        const toggleLbl = document.getElementById('sap-btn-toggle-catalog-label');
        const totalCount = (this._catalogData?.procedures || []).length || 321;
        const isOpen = Boolean(this._catalogBrowseOpen || (this._catalogQuery || '').trim());
        if (toggleBtn) {
            toggleBtn.classList.toggle('sap-btn--primary', isOpen);
            toggleBtn.setAttribute('aria-expanded', String(isOpen));
        }
        if (toggleLbl) {
            toggleLbl.textContent = isOpen ? 'Thu gọn danh sách ▴' : `Danh sách ${totalCount} kỹ thuật ▾`;
        }

        if (scrollSelectedIntoView && isOpen) {
            const listEl = box.querySelector('.sap-catalog-results');
            const selEl = listEl ? listEl.querySelector('.sap-catalog-option.is-selected') : null;
            if (listEl && selEl) {
                listEl.scrollTop = Math.max(0, selEl.offsetTop - listEl.offsetTop - 48);
            }
        }
    },

    openCatalogBrowser(sid, fromFocus = false) {
        const alignRowIfButton = () => {
            if (!fromFocus) {
                const rowEl = document.querySelector('#sap-f-catalog .sap-catalog-search-row');
                if (rowEl && typeof rowEl.scrollIntoView === 'function') {
                    rowEl.scrollIntoView({ block: 'start', behavior: 'instant' });
                }
            }
        };
        if (!this._catalogData) {
            this.ensureCatalogLoaded().then(() => {
                this._catalogBrowseOpen = true;
                this._syncCatalogBrowserDom(sid, true);
                alignRowIfButton();
            });
            return;
        }
        if (fromFocus && this._catalogBrowseOpen) return;
        this._catalogBrowseOpen = true;
        this._syncCatalogBrowserDom(sid, true);
        alignRowIfButton();
    },

    closeCatalogBrowser(sid) {
        this._catalogBrowseOpen = false;
        this._catalogQuery = '';
        const inputEl = document.getElementById('sap-catalog-search-input');
        if (inputEl) inputEl.value = '';
        this._syncCatalogBrowserDom(sid, false);
    },

    toggleCatalogBrowser(sid) {
        const currentlyOpen = Boolean(this._catalogBrowseOpen || (this._catalogQuery || '').trim());
        if (currentlyOpen) {
            this.closeCatalogBrowser(sid);
        } else {
            this.openCatalogBrowser(sid, false);
        }
    },

    setCatalogBrowseFilter(sid, filterType, val) {
        this._catalogBrowseOpen = true;
        if (filterType === 'approach') {
            this._catalogApproachFilter = val || 'all';
        } else if (filterType === 'rank') {
            this._catalogRankFilter = val || 'all';
        }
        this._syncCatalogBrowserDom(sid, false);
    },

    clearCatalogSearchAndBrowse(sid) {
        this._catalogQuery = '';
        this._catalogApproachFilter = 'all';
        this._catalogRankFilter = 'all';
        this._catalogBrowseOpen = true;
        const inputEl = document.getElementById('sap-catalog-search-input');
        if (inputEl) inputEl.value = '';
        this._syncCatalogBrowserDom(sid, false);
    },

    onCatalogSearchInput(sid, query) {
        this._catalogQuery = query || '';
        if ((this._catalogQuery || '').trim()) {
            this._catalogBrowseOpen = true;
        }
        this._syncCatalogBrowserDom(sid, false);
    },

    _defaultDeclaredColumnMode(s, rankCode) {
        const rankMap = { 'PT-ĐB': 4, 'PT-DB': 4, 'PT-I': 3, 'PT-II': 2, 'PT-III': 1 };
        const colStr = s.clinicalClassification?.columnCompliance?.surgeonBaseColumn2026 || '';
        const colRank = ({ 'ĐB': 4, 'DB': 4, 'I': 3, '1': 3, 'II': 2, '2': 2, 'III': 1, '3': 1 })[colStr] || 0;
        const pRank = rankMap[rankCode] || 0;
        if (colRank > 0 && pRank > colRank) return 'propose_over_column';
        return 'within_column';
    },

    async selectCatalogEntry(sid, entryId, rankCode) {
        const s = this._getCaseById(sid);
        if (!s) return;
        this._catalogQuery = '';
        this._catalogBrowseOpen = false;
        this._catalogApproachFilter = 'all';
        this._catalogRankFilter = 'all';
        const declaredMode = this._defaultDeclaredColumnMode(s, rankCode);
        await this.patchDraft(sid, {
            clinicalClassification: {
                procedureClass: {
                    confirmedCatalogEntryId: entryId,
                    confirmedClass: rankCode
                },
                columnCompliance: {
                    declaredMode
                }
            }
        });
    },

    // BƯỚC 2.6: Confirm all dashed-border suggestions in Step ① or Step ② in 1 single tap (never touches CK-04/08)
    async confirmStepSuggestions(sid, stepNum) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const actor = this.getEffectiveActor(s);
        const cc = s.clinicalClassification || {};
        const pgObj = cc.pathologyGroup || {};
        const pcObj = cc.procedureClass || {};
        const chips = s.clinicalChips || {};
        const pa = s.podAssignment || {};

        if (stepNum === 1) {
            const patchCc = {};
            const nextPg = (!pgObj.confirmedValue || pgObj.confirmedValue === 'unknown') ? pgObj.suggestedValue : pgObj.confirmedValue;
            if (nextPg && nextPg !== 'unknown') {
                patchCc.pathologyGroup = { confirmedValue: nextPg };
            }
            const inferredProc = !pcObj.confirmedCatalogEntryId ? this._inferSuggestedCatalogProc(s) : null;
            const nextCatId = pcObj.confirmedCatalogEntryId || inferredProc?.id || pcObj.suggestedCatalogEntryId;
            const nextRank = pcObj.confirmedClass || inferredProc?.rankCode || pcObj.suggestedClass;
            if (nextCatId && nextRank) {
                patchCc.procedureClass = { confirmedCatalogEntryId: nextCatId, confirmedClass: nextRank };
                patchCc.columnCompliance = { declaredMode: this._defaultDeclaredColumnMode(s, nextRank) };
            }
            const payload = { clinicalClassification: patchCc };
            if (!pa.wardRoom && s.wardRoom && SAP_WARD_ROOMS.includes(String(s.wardRoom))) {
                payload.podAssignment = { wardRoom: String(s.wardRoom) };
            }
            if (['benign_anorectal', 'benign_colorectal_abdominal'].includes(nextPg) && !SAP_TRAINEE_IDS.has(actor.staffId)) {
                payload.preopChecklist = { 'CK-05': { state: 'not_applicable' } };
            }
            await this.patchDraft(sid, payload, false);
            Toast.success('Đã xác nhận các gợi ý ở Bước ①');
        } else if (stepNum === 2) {
            const eff2 = this._getEffectiveStep2Suggestions(s);
            const chipPatch = {};
            if (!chips.comorbidities?.confirmed && eff2.comorbValues && eff2.comorbValues.length > 0 && !eff2.comorbValues.includes('other')) {
                const prevCm = chips.comorbidities || {};
                chipPatch.comorbidities = {
                    confirmed: true,
                    values: eff2.comorbValues,
                    ...(prevCm.medicalTreatmentNote ? { medicalTreatmentNote: prevCm.medicalTreatmentNote } : {})
                };
            }
            if (!chips.surgicalHistory?.confirmed && eff2.shStatus) {
                const prevSh = chips.surgicalHistory || {};
                chipPatch.surgicalHistory = {
                    confirmed: true,
                    status: eff2.shStatus,
                    categories: eff2.shStatus === 'present' ? (eff2.shCategories || []) : [],
                    abdominalScarType: prevSh.abdominalScarType || 'not_applicable',
                    detailNote: prevSh.detailNote || null
                };
            }
            if (!chips.allergyHistory?.confirmed && eff2.alStatus === 'none') {
                chipPatch.allergyHistory = {
                    confirmed: true,
                    status: 'none',
                    allergenGroups: [],
                    reactionSeverity: null,
                    allergenDetail: null
                };
            }
            if (!chips.socialHabits?.confirmed && eff2.socHabits) {
                chipPatch.socialHabits = {
                    confirmed: true,
                    ...eff2.socHabits
                };
            }
            if (!chips.antithromboticPlan?.confirmed && eff2.antiMode === 'none_confirmed') {
                chipPatch.antithromboticPlan = { confirmed: true, mode: 'none_confirmed' };
            }
            if (!chips.bloodAndDevices?.confirmed && eff2.bdValues && eff2.bdValues.length > 0) {
                chipPatch.bloodAndDevices = { confirmed: true, values: eff2.bdValues };
            }
            if (!chips.stomaPlan?.confirmed && eff2.stomaValue) {
                chipPatch.stomaPlan = { confirmed: true, value: eff2.stomaValue };
            }
            await this.patchChipWithSync(sid, chipPatch);
            Toast.success('Đã xác nhận các gợi ý ở Bước ②');
        }
    },

    async toggleMultiChip(sid, groupKey, val, isExclusive) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const curObj = s.clinicalChips?.[groupKey] || { confirmed: false, values: [] };
        const exclVals = groupKey === 'comorbidities' ? ['none'] : ['basic_instruments_only'];
        let nextVals = curObj.confirmed ? [...(curObj.values || [])] : [];
        if (groupKey === 'comorbidities') {
            nextVals = nextVals.map(v => v === 'cad_stent' ? 'ischemic_heart_cad' : (v === 'afib_hf' ? 'valvular_heart_hf' : v));
            nextVals = Array.from(new Set(nextVals));
        }
        if (isExclusive) {
            nextVals = [val];
        } else {
            nextVals = nextVals.filter(x => !exclVals.includes(x));
            if (nextVals.includes(val)) {
                nextVals = nextVals.filter(x => x !== val);
            } else {
                nextVals.push(val);
            }
            if (nextVals.length === 0) {
                nextVals = exclVals[0] && !(s.approachType === 'robot' && exclVals[0] === 'basic_instruments_only') ? [exclVals[0]] : [val];
            }
        }
        const nextGroupPayload = { confirmed: true, values: nextVals };
        if (groupKey === 'comorbidities') {
            if (!nextVals.includes('none') && curObj.medicalTreatmentNote) {
                nextGroupPayload.medicalTreatmentNote = curObj.medicalTreatmentNote;
            }
            if (nextVals.includes('other') && curObj.otherComorbidityNote) {
                nextGroupPayload.otherComorbidityNote = curObj.otherComorbidityNote;
            }
        }
        await this.patchChipWithSync(sid, { [groupKey]: nextGroupPayload });
    },

    async updateComorbidityNote(sid, field, value) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const cur = s.clinicalChips?.comorbidities || { confirmed: true, values: ['none'] };
        await this.patchChipWithSync(sid, {
            comorbidities: {
                confirmed: true,
                values: cur.values || [],
                medicalTreatmentNote: field === 'medicalTreatmentNote' ? value : (cur.medicalTreatmentNote || ''),
                otherComorbidityNote: field === 'otherComorbidityNote' ? value : (cur.otherComorbidityNote || '')
            }
        });
    },

    async selectSurgicalHistoryStatus(sid, statusVal) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.surgicalHistory || {};
        const eff2 = this._getEffectiveStep2Suggestions(s);
        const initCats = statusVal === 'present'
            ? ((prev.categories && prev.categories.length > 0) ? prev.categories : (eff2.shCategories || []))
            : [];
        await this.patchChipWithSync(sid, {
            surgicalHistory: {
                confirmed: true,
                status: statusVal,
                categories: initCats,
                abdominalScarType: statusVal === 'present' ? (prev.abdominalScarType || 'not_applicable') : 'not_applicable',
                detailNote: statusVal === 'present' ? (prev.detailNote || '') : null
            }
        });
    },

    async toggleSurgicalCategory(sid, catVal) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.surgicalHistory || {};
        const curCats = Array.isArray(prev.categories) ? [...prev.categories] : [];
        const nextCats = curCats.includes(catVal) ? curCats.filter(x => x !== catVal) : [...curCats, catVal];
        const hasAbd = nextCats.includes('prior_colorectal_stoma') || nextCats.includes('prior_abdominal_pelvic');
        await this.patchChipWithSync(sid, {
            surgicalHistory: {
                confirmed: true,
                status: 'present',
                categories: nextCats,
                abdominalScarType: hasAbd ? (prev.abdominalScarType || 'not_applicable') : 'not_applicable',
                detailNote: prev.detailNote || ''
            }
        });
    },

    async selectAbdominalScarType(sid, scarType) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.surgicalHistory || {};
        await this.patchChipWithSync(sid, {
            surgicalHistory: {
                confirmed: true,
                status: 'present',
                categories: prev.categories || [],
                abdominalScarType: scarType,
                detailNote: prev.detailNote || ''
            }
        });
    },

    async updateSurgicalHistoryDetail(sid, detailNote) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.surgicalHistory || {};
        await this.patchChipWithSync(sid, {
            surgicalHistory: {
                confirmed: true,
                status: 'present',
                categories: prev.categories || [],
                abdominalScarType: prev.abdominalScarType || 'not_applicable',
                detailNote
            }
        });
    },

    async selectAllergyStatus(sid, statusVal) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.allergyHistory || {};
        await this.patchChipWithSync(sid, {
            allergyHistory: {
                confirmed: true,
                status: statusVal,
                allergenGroups: statusVal === 'present'
                    ? ((prev.allergenGroups && prev.allergenGroups.length > 0) ? prev.allergenGroups : ['drug'])
                    : [],
                reactionSeverity: statusVal === 'present' ? (prev.reactionSeverity || 'mild_moderate') : null,
                allergenDetail: statusVal === 'present' ? (prev.allergenDetail || '') : null
            }
        });
    },

    async toggleAllergyGroup(sid, grpVal) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.allergyHistory || {};
        const curGrps = Array.isArray(prev.allergenGroups) ? [...prev.allergenGroups] : [];
        let nextGrps = curGrps.includes(grpVal) ? curGrps.filter(x => x !== grpVal) : [...curGrps, grpVal];
        if (nextGrps.length === 0) nextGrps = [grpVal];
        await this.patchChipWithSync(sid, {
            allergyHistory: {
                confirmed: true,
                status: 'present',
                allergenGroups: nextGrps,
                reactionSeverity: prev.reactionSeverity || 'mild_moderate',
                allergenDetail: prev.allergenDetail || ''
            }
        });
    },

    async selectAllergySeverity(sid, sevVal) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.allergyHistory || {};
        await this.patchChipWithSync(sid, {
            allergyHistory: {
                confirmed: true,
                status: 'present',
                allergenGroups: (prev.allergenGroups && prev.allergenGroups.length > 0) ? prev.allergenGroups : ['drug'],
                reactionSeverity: sevVal,
                allergenDetail: prev.allergenDetail || ''
            }
        });
    },

    async updateAllergyDetail(sid, detailVal) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.allergyHistory || {};
        await this.patchChipWithSync(sid, {
            allergyHistory: {
                confirmed: true,
                status: 'present',
                allergenGroups: (prev.allergenGroups && prev.allergenGroups.length > 0) ? prev.allergenGroups : ['drug'],
                reactionSeverity: prev.reactionSeverity || 'mild_moderate',
                allergenDetail: detailVal
            }
        });
    },

    async updateSocialHabits(sid, partialObj) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.socialHabits || {};
        const eff2 = this._getEffectiveStep2Suggestions(s);
        const fallbackAlc = prev.confirmed ? prev.alcoholUse : (prev.alcoholUse || eff2.socHabits?.alcoholUse || 'none');
        const fallbackSmkSt = prev.confirmed ? prev.smoking?.status : (prev.smoking?.status || eff2.socHabits?.smoking?.status || 'no');
        const fallbackSubSt = prev.confirmed ? prev.substanceAbuse?.status : (prev.substanceAbuse?.status || eff2.socHabits?.substanceAbuse?.status || 'no');

        const nextAlc = partialObj.alcoholUse !== undefined ? partialObj.alcoholUse : fallbackAlc;
        const nextSmkIn = partialObj.smoking || {};
        const nextSmkSt = nextSmkIn.status !== undefined ? nextSmkIn.status : fallbackSmkSt;
        const isSmokingActive = ['current', 'former'].includes(nextSmkSt);
        const nextPyUnknown = isSmokingActive
            ? (nextSmkIn.packYearsUnknown !== undefined ? Boolean(nextSmkIn.packYearsUnknown) : Boolean(prev.smoking?.packYearsUnknown))
            : false;
        const nextPyVal = isSmokingActive && !nextPyUnknown
            ? (nextSmkIn.packYears !== undefined ? nextSmkIn.packYears : (prev.smoking?.packYears ?? null))
            : null;

        const nextSubIn = partialObj.substanceAbuse || {};
        const nextSubSt = nextSubIn.status !== undefined ? nextSubIn.status : fallbackSubSt;
        const nextSubNote = nextSubSt === 'yes'
            ? (nextSubIn.substanceNote !== undefined ? nextSubIn.substanceNote : (prev.substanceAbuse?.substanceNote || ''))
            : null;

        await this.patchChipWithSync(sid, {
            socialHabits: {
                confirmed: Boolean(nextAlc && nextSmkSt && nextSubSt),
                alcoholUse: nextAlc,
                smoking: {
                    status: nextSmkSt,
                    packYears: nextPyVal,
                    packYearsUnknown: nextPyUnknown
                },
                substanceAbuse: {
                    status: nextSubSt,
                    substanceNote: nextSubNote
                }
            }
        });
    },

    async selectPackYearPreset(sid, numVal) {
        await this.updateSocialHabits(sid, {
            smoking: {
                packYears: Number(numVal),
                packYearsUnknown: false
            }
        });
    },

    async updatePackYearsInput(sid, rawStr) {
        const cleaned = String(rawStr || '').trim().replace(',', '.');
        if (!cleaned) {
            await this.updateSocialHabits(sid, {
                smoking: {
                    packYears: null,
                    packYearsUnknown: false
                }
            });
            return;
        }
        const num = Number(cleaned);
        if (Number.isNaN(num) || num < 0.1 || num > 200.0) {
            Toast.warning('Số gói/năm cần nằm trong khoảng 0.1 đến 200.');
            this._refreshOpenModal(sid);
            return;
        }
        await this.updateSocialHabits(sid, {
            smoking: {
                packYears: Math.round(num * 10) / 10,
                packYearsUnknown: false
            }
        });
    },

    async togglePackYearsUnknown(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const curUnk = Boolean(s.clinicalChips?.socialHabits?.smoking?.packYearsUnknown);
        await this.updateSocialHabits(sid, {
            smoking: {
                packYears: null,
                packYearsUnknown: !curUnk
            }
        });
    },

    async setHighRiskHistoryPlan(sid, note) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const actor = this.getEffectiveActor(s);
        const isTrainee = SAP_TRAINEE_IDS.has(actor.staffId);
        await this.patchDraft(sid, {
            preopChecklist: {
                'CK-03': {
                    state: isTrainee ? 'prepared_ok' : 'verified_abnormal_planned',
                    clinicalPlanNote: String(note || '').trim()
                }
            }
        });
    },

    async selectAntithromboticMode(sid, mode) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.antithromboticPlan || {};
        await this.patchChipWithSync(sid, {
            antithromboticPlan: {
                ...prev,
                confirmed: true,
                mode
            }
        });
    },

    async updateAntithromboticDetail(sid, field, value) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const prev = s.clinicalChips?.antithromboticPlan || {};
        await this.patchChipWithSync(sid, {
            antithromboticPlan: {
                ...prev,
                confirmed: true,
                [field]: value
            }
        });
    },

    async updateContextField(sid, ctxKey, partialObj) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const curCtx = s.clinicalChips?.contextChips?.[ctxKey] || {};
        const nextCtx = { ...curCtx, ...partialObj };
        const mergedChips = {
            ...(s.clinicalChips || {}),
            contextChips: {
                ...(s.clinicalChips?.contextChips || {}),
                [ctxKey]: nextCtx
            }
        };
        const actor = this.getEffectiveActor(s);
        const ckPatch = this._buildSyncedStep2ChecklistPatch(s, actor, mergedChips);
        const payload = {
            clinicalChips: {
                contextChips: {
                    [ctxKey]: nextCtx
                }
            }
        };
        if (ckPatch) payload.preopChecklist = ckPatch;
        await this.patchDraft(sid, payload);
    },

    async toggleCancerLocation(sid, locVal) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const curLocs = s.clinicalChips?.contextChips?.cancerContext?.tumorLocation || [];
        const nextLocs = curLocs.includes(locVal) ? curLocs.filter(x => x !== locVal) : [...curLocs, locVal];
        await this.updateContextField(sid, 'cancerContext', { tumorLocation: nextLocs });
    },

    async updateCancerStage(sid, stageKey, val, timingTab = 'c') {
        const s = this._getCaseById(sid);
        if (!s) return;
        const b3 = s.clinicalChips?.contextChips?.cancerContext || {};
        if (timingTab === 'yc') {
            const curYc = b3.restagingPostNeoadjuvant || {};
            const mappedKey = stageKey === 'T' ? 'ycT' : (stageKey === 'N' ? 'ycN' : (stageKey === 'M' ? 'ycM' : stageKey));
            await this.updateContextField(sid, 'cancerContext', {
                restagingPostNeoadjuvant: {
                    ...curYc,
                    [mappedKey]: val
                }
            });
            return;
        }
        const curBase = b3.baselineClinicalStage || b3.clinicalStage || {};
        const mappedBaseKey = stageKey === 'T' ? 'cT' : (stageKey === 'N' ? 'cN' : (stageKey === 'M' ? 'cM' : stageKey));
        const nextBase = { ...curBase, [mappedBaseKey]: val };
        await this.updateContextField(sid, 'cancerContext', {
            baselineClinicalStage: nextBase,
            clinicalStage: nextBase
        });
    },

    async setChecklistState(sid, code, nextState) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const actor = this.getEffectiveActor(s);
        const isTrainee = SAP_TRAINEE_IDS.has(actor.staffId);
        const curItem = s.preopChecklist?.[code] || {};
        const itemPatch = { state: nextState };
        if (code === 'CK-02' && ['verified_ok', 'prepared_ok'].includes(nextState)) {
            const curSubs = curItem.subChecks || {};
            const targetSub = isTrainee ? 'prepared_ok' : 'verified_ok';
            itemPatch.subChecks = {
                preAnesthesiaExam: curSubs.preAnesthesiaExam && curSubs.preAnesthesiaExam !== 'unverified' ? curSubs.preAnesthesiaExam : targetSub,
                ecg: curSubs.ecg && curSubs.ecg !== 'unverified' ? curSubs.ecg : targetSub,
                chestImaging: curSubs.chestImaging && curSubs.chestImaging !== 'unverified' ? curSubs.chestImaging : targetSub,
                echo: curSubs.echo && curSubs.echo !== 'unverified' ? curSubs.echo : (isTrainee ? 'prepared_ok' : 'not_indicated')
            };
        }
        await this.patchDraft(sid, { preopChecklist: { [code]: itemPatch } });
    },

    async setChecklistNote(sid, code, state, note) {
        await this.patchDraft(sid, {
            preopChecklist: {
                [code]: { state, clinicalPlanNote: note }
            }
        });
    },

    async cycleSubCheck(sid, subKey, curVal, isTrainee) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const curCk02 = s.preopChecklist?.['CK-02'] || { state: 'unverified', subChecks: {} };
        let nextVal;
        if (isTrainee) {
            nextVal = curVal === 'prepared_ok' ? 'unverified' : 'prepared_ok';
        } else if (subKey === 'preAnesthesiaExam') {
            nextVal = curVal === 'verified_ok' ? 'unverified' : 'verified_ok';
        } else {
            nextVal = curVal === 'verified_ok' ? 'not_indicated' : (curVal === 'not_indicated' ? 'unverified' : 'verified_ok');
        }
        const nextSubs = { ...(curCk02.subChecks || {}), [subKey]: nextVal };
        const nextMainState = curCk02.state === 'unverified' ? (isTrainee ? 'prepared_ok' : 'verified_ok') : curCk02.state;
        await this.patchDraft(sid, {
            preopChecklist: {
                'CK-02': {
                    state: nextMainState,
                    subChecks: nextSubs
                }
            }
        });
    },

    // BƯỚC 2.7: Run Bulk Routine Confirm + Start 10-Second Floating Undo Bar
    async runBulkConfirm(sid) {
        if (this._bulkUndoTimer) clearTimeout(this._bulkUndoTimer);
        this._bulkUndoExpiresAt = Date.now() + 10000;
        const updated = await this.patchDraft(sid, { bulkAction: 'bulk_confirm_routine' });
        if (updated) {
            this._bulkUndoTimer = setTimeout(() => {
                this._bulkUndoExpiresAt = 0;
                this._bulkUndoTimer = null;
                if (this._openCaseId === sid) this._refreshOpenModal(sid);
            }, 10000);
        }
    },

    async undoBulkConfirm(sid) {
        if (this._bulkUndoTimer) {
            clearTimeout(this._bulkUndoTimer);
            this._bulkUndoTimer = null;
        }
        this._bulkUndoExpiresAt = 0;
        await this.patchDraft(sid, { bulkAction: 'undo_bulk_confirm' });
        Toast.info('Đã hoàn tác xác nhận nhanh');
    },

    // ── Workflow Transitions: Request Verify, Submit, Emergency, Preapprove, Approve (& Next), Return, Hold, Revoke ──
    async requestAttendingVerify(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const actor = this.getEffectiveActor(s);
        const ckSync = this._buildSyncedStep2ChecklistPatch(s, actor);
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/request-verify`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                ...(ckSync ? { draft: { preopChecklist: ckSync } } : {})
            }, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            App.renderCurrentPage();
            Modal.close();
            Toast.success('Đã gửi thông báo mời Bác sĩ mổ chính xác nhận & trình duyệt!');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    async submitRoutineForApproval(sid, fromExtraDrawer = false) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const cfg = this.getConfig();
        const actor = this.getEffectiveActor(s);
        const sla = this._computeSlaDisplay(s, cfg);
        const needLate = sla.isOverdue && String(s.approval?.lateReason || '').trim().length < 5;
        const needActing = !SAP_BCN_IDS.has(actor.staffId) && Number(actor.staffId) !== Number(s.mainSurgeon) && Number(actor.staffId) !== Number(s.coordinatingAttendingStaffId);

        let lateReason = s.approval?.lateReason || '';
        let proxyReasonChip = '';
        let actingReason = '';
        if (fromExtraDrawer) {
            lateReason = document.getElementById('sap-late-reason')?.value?.trim() || lateReason;
            if (needActing) {
                proxyReasonChip = this._proxyChipDraft || 'main_surgeon_in_or';
                actingReason = document.getElementById('sap-acting-reason')?.value?.trim()
                    || SAP_PROXY_REASON_CHIPS.find(x => x.value === proxyReasonChip)?.label
                    || '';
            }
        } else if (needLate || needActing) {
            this._activeActionDrawer = 'submit_extra';
            this._refreshOpenModal(sid);
            requestAnimationFrame(() => this._scrollToFieldInDrawer('sap-subdrawer-submit-extra'));
            return;
        }

        const ckSync = this._buildSyncedStep2ChecklistPatch(s, actor);
        const body = {
            expectedCaseRevision: s.caseRevision,
            ...(ckSync ? { draft: { preopChecklist: ckSync } } : {}),
            ...(lateReason ? { lateReason } : {}),
            ...(proxyReasonChip ? { proxyReasonChip } : {}),
            ...(actingReason ? { actingForMainSurgeonReason: actingReason } : {})
        };
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/submit`, 'POST', body, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            this._lastGateErrors = null;
            this._activeActionDrawer = null;
            App.renderCurrentPage();
            Modal.close();
            Toast.success('Đã trình duyệt mổ tại khoa thành công!');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    async submitEmergencyException(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const reason = document.getElementById('sap-em-reason')?.value?.trim() || '';
        const contactedAt = document.getElementById('sap-em-time')?.value?.trim() || new Date().toISOString();
        const ownerId = Number(this._emOwnerDraft || s.mainSurgeon || 0);
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/submit-emergency`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                emergencyReasonNote: reason,
                verbalConsultRecord: {
                    contactedLeaderStaffId: Number(this._emLeaderDraft || 1),
                    contactChannel: this._emChannelDraft || 'phone',
                    contactedAt
                },
                postOpFollowUpOwnerStaffId: ownerId
            }, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            this._activeActionDrawer = null;
            App.renderCurrentPage();
            Modal.close();
            Toast.success('Đã ghi nhận Ngoại lệ Cấp cứu — Không làm chậm xử trí lâm sàng!');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    // BƯỚC 3.2 & 3.4: BCN Primary Decision (Approve / Preapprove / Re-approve) + Optional "Open Next Case"
    async handleBcnPrimaryDecision(sid, openNextAfter = false) {
        let s = this._getCaseById(sid);
        if (!s) return;
        const cfg = this.getConfig();
        const actor = this.getEffectiveActor(s);
        const note = document.getElementById('sap-bcn-note')?.value?.trim() || '';
        const backupReason = document.getElementById('sap-em-backup-reason')?.value?.trim() || '';
        const hasDel = this._hasActiveDelegationForDeputy();
        const canFinalApprove = actor.staffId === SAP_CHIEF_ID || (actor.staffId === SAP_DEPUTY_ID && (hasDel || s.approval?.status === 'emergency_exception_pending_ack'));
        const pcObj = s.clinicalClassification?.procedureClass || {};
        const bcnDraft = (this._bcnVerifyDraft && this._bcnVerifyDraft[sid]) || {};
        const isCustom = Boolean(pcObj.isCustomOutsideCatalog || pcObj.isCustomProcedure);
        const verClass = bcnDraft.verifiedClass || pcObj.verifiedClass || '';
        const verBasis = bcnDraft.verifiedBasisCode || pcObj.verifiedBasisCode || 'tt50_by_analogy';
        const verBasisNote = bcnDraft.verifiedBasisNote || pcObj.verifiedBasisNote || '';
        const extPrivConf = bcnDraft.externalPrivilegeConfirmed !== undefined
            ? Boolean(bcnDraft.externalPrivilegeConfirmed)
            : Boolean(s.clinicalClassification?.columnCompliance?.externalPrivilegeConfirmed);

        try {
            // If case is in reapproval_required, BCN confirms re-submission atomically first
            if (s.approval?.status === 'reapproval_required') {
                const ckSync = this._buildSyncedStep2ChecklistPatch(s, actor);
                const subRes = await this._api(`/api/surgery-approval/${sid}/submit`, 'POST', {
                    expectedCaseRevision: s.caseRevision,
                    ...(ckSync ? { draft: { preopChecklist: ckSync } } : {}),
                    lateReason: s.approval?.lateReason || 'Cập nhật thay đổi sau duyệt để BCN duyệt lại',
                    actingForMainSurgeonReason: 'Ban Chủ nhiệm kiểm tra trực tiếp thay đổi và phê duyệt lại'
                }, { allowSimulation: true });
                if (subRes?.surgery) {
                    this._syncSurgeryInStore(subRes.surgery);
                    s = subRes.surgery;
                }
            }

            const endpoint = canFinalApprove
                ? `/api/surgery-approval/${sid}/approve`
                : `/api/surgery-approval/${sid}/preapprove`;
            const res = await this._api(endpoint, 'POST', {
                expectedCaseRevision: s.caseRevision,
                note,
                verifyPrivilege: true,
                externalPrivilegeConfirmed: extPrivConf || true,
                ...(isCustom && verClass ? {
                    verifiedProcedureClass: verClass,
                    verifiedBasisCode: verBasis,
                    verifiedBasisNote: verBasisNote
                } : {}),
                ...(backupReason ? { emergencyBackupReason: backupReason } : {})
            }, { allowSimulation: true });

            if (res?.surgery) {
                this._syncSurgeryInStore(res.surgery);
            }
            App.renderCurrentPage();

            if (openNextAfter) {
                const nextId = this._getNextPendingBcnCaseId(sid, actor, cfg);
                if (nextId) {
                    Toast.success(`${canFinalApprove ? 'Đã duyệt' : 'Đã tiền duyệt'} — Đang mở ca kế tiếp...`);
                    await this.openCaseModal(nextId, { viewMode: 'summary' });
                    return;
                }
                Modal.close();
                Toast.success('Đã hoàn tất toàn bộ hàng đợi ca chờ duyệt!');
                return;
            }
            Modal.close();
            Toast.success(canFinalApprove ? 'Đã phê duyệt mổ tại khoa thành công!' : 'Đã hoàn tất Tiền duyệt — Chờ Trưởng khoa phê duyệt!');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    async submitBcnReturn(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const note = document.getElementById('sap-return-note')?.value?.trim() || '';
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/return`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                feedbackChips: this._returnChipDraft,
                feedbackNote: note
            }, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            this._activeActionDrawer = null;
            App.renderCurrentPage();
            Modal.close();
            Toast.success('Đã trả hồ sơ kèm hướng dẫn bổ sung cho Bác sĩ mổ chính!');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    async submitHoldPostApproval(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const reason = document.getElementById('sap-hold-reason')?.value?.trim() || '';
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/hold-post-approval`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                holdCategory: this._holdCatDraft || 'clinical_change',
                holdReason: reason
            }, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            this._activeActionDrawer = null;
            App.renderCurrentPage();
            Modal.close();
            Toast.warning('Đã đặt trạng thái Tạm hoãn tại khoa cho ca mổ.');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    async submitReleaseHold(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const note = document.getElementById('sap-release-note')?.value?.trim() || '';
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/release-hold`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                releaseNote: note
            }, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            this._activeActionDrawer = null;
            App.renderCurrentPage();
            Modal.close();
            Toast.success('Đã gỡ Tạm hoãn — Khôi phục trạng thái Đã duyệt tại khoa!');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    async submitRevokeApproval(sid) {
        const s = this._getCaseById(sid);
        if (!s) return;
        const reason = document.getElementById('sap-revoke-reason')?.value?.trim() || '';
        try {
            const res = await this._api(`/api/surgery-approval/${sid}/revoke`, 'POST', {
                expectedCaseRevision: s.caseRevision,
                revokeReason: reason
            }, { allowSimulation: true });
            if (res?.surgery) this._syncSurgeryInStore(res.surgery);
            this._activeActionDrawer = null;
            App.renderCurrentPage();
            Modal.close();
            Toast.warning('Đã thu hồi phê duyệt tại khoa.');
        } catch (err) {
            this._handleMutationError(sid, err);
        }
    },

    // ── BƯỚC 2.10: Map HTTP 422 Server Gate Errors -> Clean Natural Vietnamese + Jump Links (Zero Raw Codes!) ──
    _mapSingleBlockingCode(rawCode) {
        const codeStr = String(rawCode || '').trim();
        if (SAP_GATE_REASON_MAP[codeStr]) return SAP_GATE_REASON_MAP[codeStr];

        const ckTitle = code => SAP_CK_INDEPENDENT_ITEMS.find(m => m.code === code)?.title
            || (code === 'CK-03' ? 'Tiền sử toàn diện & Thuốc chống huyết khối (Bước ②)'
                : code === 'CK-05' ? 'Giải phẫu bệnh & Giai đoạn u (Bước ②)'
                    : code === 'CK-07' ? 'Dự trù máu & thiết bị (Bước ②)' : 'Mục bảng kiểm');

        const ckStepAndField = code => {
            if (code === 'CK-03') return { step: 2, fieldId: 'sap-f-comorbidities' };
            if (code === 'CK-05') return { step: 2, fieldId: 'sap-f-context-module' };
            if (code === 'CK-07') return { step: 2, fieldId: 'sap-f-blood-devices' };
            return { step: 3, fieldId: `sap-ck-row-${code}` };
        };

        const mInvalid = codeStr.match(/^(CK-0\d)_INVALID_STATE/);
        if (mInvalid) {
            const c = mInvalid[1];
            const loc = ckStepAndField(c);
            return { ...loc, label: `Chưa xác nhận mục: ${ckTitle(c)}` };
        }
        const mAtt = codeStr.match(/^(CK-0\d)_REQUIRES_ATTENDING_VERIFICATION$/);
        if (mAtt) {
            const c = mAtt[1];
            const loc = ckStepAndField(c);
            return { ...loc, label: `Bác sĩ chính chưa xác nhận: ${ckTitle(c)}` };
        }
        const mPlan = codeStr.match(/^(CK-0\d)_CLINICAL_PLAN_NOTE_REQUIRED$/);
        if (mPlan) {
            const c = mPlan[1];
            const loc = ckStepAndField(c);
            return { ...loc, label: `Chưa ghi kế hoạch xử trí bất thường cho: ${ckTitle(c)}` };
        }
        return null;
    },

    _handleMutationError(sid, err) {
        const code = err?.code || '';
        const reasons = err?.payload?.details?.blockingReasons || err?.payload?.blockingReasons || [];
        const mapped = [];

        if (code === 'LATE_REASON_REQUIRED' || code === 'ACTING_REASON_REQUIRED' || code === 'PROXY_SUBMIT_REASON_REQUIRED') {
            this._activeActionDrawer = 'submit_extra';
            this._refreshOpenModal(sid);
            Toast.warning(err.message);
            return;
        }
        if (code === 'CUSTOM_PROCEDURE_VERIFICATION_REQUIRED' || code === 'VERIFIED_BASIS_NOTE_REQUIRED') {
            this._bcnViewMode = 'summary';
            this._refreshOpenModal(sid);
            Toast.warning(err.message);
            return;
        }

        if (Array.isArray(reasons) && reasons.length > 0) {
            const seenLabels = new Set();
            for (const r of reasons) {
                const item = this._mapSingleBlockingCode(r);
                if (item && !seenLabels.has(item.label)) {
                    seenLabels.add(item.label);
                    mapped.push(item);
                }
            }
        } else if (SAP_GATE_REASON_MAP[code]) {
            mapped.push(SAP_GATE_REASON_MAP[code]);
        } else if (code === 'PROCEDURE_CATALOG_DISAMBIGUATION_REQUIRED') {
            mapped.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa chọn kỹ thuật mổ cụ thể trong Danh mục DVKT phẫu thuật BVBD (321 kỹ thuật)' });
        } else if (code === 'UNCLASSIFIED_PROCEDURE_NOTE_REQUIRED') {
            mapped.push({ step: 1, fieldId: 'sap-f-catalog', label: 'Chưa nhập thuyết minh cho kỹ thuật không phân loại' });
        } else if (code === 'OVER_COLUMN_FORBIDDEN_FOR_ELECTIVE' || code === 'OVER_COLUMN_DETECTED') {
            mapped.push({ step: 1, fieldId: 'sap-f-catalog', label: err.message });
        }

        if (mapped.length > 0) {
            this._lastGateErrors = mapped;
            this._bcnViewMode = 'steps';
            this._currentFocusStep = mapped[0].step;
            this._expandedSteps[mapped[0].step] = true;
            this._highlightFieldId = mapped[0].fieldId;
            this._refreshOpenModal(sid);
            requestAnimationFrame(() => this._scrollToFieldInDrawer('sap-gate-error-banner'));
            Toast.warning(`Vui lòng hoàn tất ${mapped.length} mục còn thiếu được liệt kê.`);
            return;
        }

        // Strip any residual internal codes if present in message
        const cleanMsg = String(err?.message || 'Không thể thực hiện thao tác')
            .replace(/\s*\([CCK0-9\-]+\)/g, '');
        Toast.error(cleanMsg);
    },

    // ===== FEAT-241: MOBILE TOOLS SHEET & SCOPE MODAL =====
    openMobileToolsSheet() {
        const actor = this.getEffectiveActor(null);
        const isActorBcn = SAP_BCN_IDS.has(actor.staffId);
        const isSuperAdmin = typeof App !== 'undefined' && App.isSuperAdmin && App.isSuperAdmin();
        Modal.open('Tiện ích Duyệt mổ', `
            <div class="sap-sheet-actions">
                <button type="button" class="sap-sheet-btn" onclick="Modal.close();App.navigate('surgery')">
                    <span>${this._ico('calendar', 15)} Sang tab Lịch mổ tuần</span><span>Mở tab</span>
                </button>
                <button type="button" class="sap-sheet-btn" onclick="Modal.close();SurgeryApprovalPage.openMobileScopeModal()">
                    <span>${this._ico('building', 15)} Phạm vi duyệt khoa (HD.04.KHTH)</span><span>Xem</span>
                </button>
                ${isActorBcn ? `
                <button type="button" class="sap-sheet-btn ${this._kpiBarOpen ? 'is-active' : ''}" onclick="Modal.close();SurgeryApprovalPage.toggleDualKpiBar()">
                    <span>${this._ico('bar-chart', 15)} ${this._kpiBarOpen ? 'Ẩn thanh KPI BCN' : 'Hiện thanh KPI BCN'}</span><span>${this._kpiBarOpen ? 'Đang bật' : 'Tắt'}</span>
                </button>` : ''}
                ${isSuperAdmin ? `
                <button type="button" class="sap-sheet-btn ${this._mobileCanaryExpanded ? 'is-active' : ''}" onclick="Modal.close();SurgeryApprovalPage.toggleMobileCanarySection()">
                    <span>${this._ico('flask', 15)} ${this._mobileCanaryExpanded ? 'Thu gọn bảng Canary / Giả lập' : 'Mở bảng Canary / Giả lập'}</span><span>SuperAdmin</span>
                </button>` : ''}
            </div>
        `);
    },

    toggleMobileCanarySection() {
        this._mobileCanaryExpanded = !this._mobileCanaryExpanded;
        if (this._mobileCanaryExpanded) this._canaryCollapsedMobile = false;
        App.renderCurrentPage();
    },

    openMobileScopeModal() {
        Modal.open('Phạm vi duyệt mổ tại khoa (HD.04.KHTH)', `
            <div style="font-size:14px;line-height:1.55;color:var(--text-primary);display:flex;flex-direction:column;gap:10px;">
                <p><strong>Duyệt mổ nội bộ Khoa PTĐTT (= Bước 01–04 quy trình toàn viện HD.04.KHTH, độc lập HIS)</strong> — Nhãn Đã duyệt xác nhận hoàn tất rà soát tại khoa trước khi chuyển <strong>Bước 05 Khám tiền mê GMHS 1</strong>.</p>
                <p style="color:var(--text-secondary);">Chi tiết: kiểm tra chỉ định, xếp cột phẫu thuật viên 2026, thuốc chống huyết khối, cận lâm sàng tiền phẫu và cam kết phẫu thuật, trước khi chuyển Bước 05 toàn viện (Khám tiền mê tại Khoa GMHS 1) và Bước 06–08 (Phòng KHTH / Ban Giám đốc duyệt trên HIS, in lưu HSBA).</p>
            </div>
        `);
    }
};
