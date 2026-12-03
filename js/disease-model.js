// ===== DISEASE MODEL ENGINE — SSoT Taxonomy Classifier (ICD-10 x 6 Clinical Axes) =====
// Mirrors scripts/disease_model_engine.py & data/disease_taxonomy_2026.json (100% parity).
(function (root) {
    'use strict';

    const DEFAULT_TAXONOMY = {
        version: '2026.1',
        ageGroups: [
            { key: '<40', label: 'Dưới 40 tuổi', min: 0, max: 39 },
            { key: '40-49', label: '40–49 tuổi', min: 40, max: 49 },
            { key: '50-59', label: '50–59 tuổi', min: 50, max: 59 },
            { key: '60-69', label: '60–69 tuổi', min: 60, max: 69 },
            { key: '70-79', label: '70–79 tuổi', min: 70, max: 79 },
            { key: '>=80', label: 'Từ 80 tuổi trở lên', min: 80, max: 150 }
        ],
        cancerHistoryPattern: '(?:\\bk\\b|ung thu|\\bu ac\\b|carcinom|carcimatosis)',
        icdGroups: [
            {
                key: 'Z43_Z93',
                icdCode: 'Z43 / Z93',
                label: 'Đóng, mở & sửa Hậu môn nhân tạo',
                shortLabel: 'Hậu môn nhân tạo (Z43/Z93)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: [
                    '(?:hoi trang ra da|hau mon nhan tao|\\bhmnt\\b|dong hoi trang|dong hau mon|tai lap luu thong|lap lai luu thong|dong stoma|mo hoi trang ra da|mo dai trang ra da|lo mo thong|sa hmnt|hep hmnt|hartmann reversal)'
                ],
                excludeDiagPatterns: [
                    '(?:\\bk\\b|ung thu|\\bu ac\\b|carcinom).*(?:chua mo|chua phau thuat)'
                ]
            },
            {
                key: 'C19_C21',
                icdCode: 'C19–C21',
                label: 'Ung thư trực tràng, nối sigma–TT & ống hậu môn',
                shortLabel: 'K Trực tràng & Ống HM (C19–C21)',
                malignancy: 'malignant',
                target: 'diag',
                patterns: [
                    '(?:^|\\b)(?:k|ung thu|u ac|carcinom|ca)\\b.*(?:truc trang|ong hau mon|noi dai truc trang|dt-tt|sigma.?truc trang)',
                    '(?:truc trang|ong hau mon).*(?:k|ung thu|u ac|carcinom)',
                    '(?:^|\\b)u (?:truc trang|duoi niem truc trang)\\b',
                    '\\bu lst-ng truc trang\\b'
                ]
            },
            {
                key: 'C18',
                icdCode: 'C18',
                label: 'Ung thư đại tràng các đoạn',
                shortLabel: 'K Đại tràng (C18)',
                malignancy: 'malignant',
                target: 'diag',
                patterns: [
                    '(?:^|\\b)(?:k|ung thu|u ac|carcinom|ca)\\b.*(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach)',
                    '(?:dai trang|manh trang|hoi manh trang|sigma).*(?:k|ung thu|u ac|carcinom)',
                    '(?:^|\\b)u (?:cua )?(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach)\\b'
                ]
            },
            {
                key: 'C15_C26_OTHER',
                icdCode: 'C15–C17, C22–C26',
                label: 'Ung thư dạ dày, thực quản, GIST & tiêu hóa khác',
                shortLabel: 'K Dạ dày, GIST & TH khác (C15–C26)',
                malignancy: 'malignant',
                target: 'diag',
                patterns: [
                    '(?:^|\\b)(?:k|ung thu|u ac|carcinom|carcinomatosis|carcimatosis|sarcoma|gist|u mo dem)\\b',
                    '\\b(?:u hang vi|u duoi niem (?:than vi|hang vi|phinh vi|da day|ta trang|thuc quan)|u da day|u tuy|u gan|u duong mat|u thuc quan|u ruot non|u hoi trang|u hong trang|u sau phuc mac|di can|ac tinh|lymphoma)\\b'
                ]
            },
            {
                key: 'K64',
                icdCode: 'K64',
                label: 'Bệnh trĩ (nội / ngoại / hỗn hợp / xuất huyết)',
                shortLabel: 'Bệnh trĩ (K64)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: ['(?:\\btri\\b|bui tri|sa tri)']
            },
            {
                key: 'K60_K61_FISTULA',
                icdCode: 'K60.3–K61 / L05',
                label: 'Rò hậu môn, Áp xe cạnh hậu môn & Xoang lông cùng cụt',
                shortLabel: 'Rò HM / Áp xe / Xoang lông (K60–K61)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: [
                    '(?:ro hau mon|ro canh hau mon|ro truc trang|ap xe|apxe|abcess|abscess|ro luan|ro luon|viem mu canh hau mon|xoang.*long|pilonidal|ro cung cut|ro vung cung cut|ro vung mong)'
                ]
            },
            {
                key: 'A63_0',
                icdCode: 'A63.0',
                label: 'Condyloma / Sùi mào gà hậu môn',
                shortLabel: 'Condyloma hậu môn (A63.0)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: ['(?:condyloma|sui mao ga|u nhu hau mon)']
            },
            {
                key: 'K60_K62_OTHER',
                icdCode: 'K60.0–K62',
                label: 'Bệnh hậu môn – trực tràng lành tính khác (Nứt, Hẹp, Sa)',
                shortLabel: 'Nứt / Hẹp / Sa HM-TT (K60–K62)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: [
                    '(?:nut hau mon|nut ke hau mon|hep hau mon|sa truc trang|sa san chau|da thua hau mon|u hau mon|polyp hau mon|polyp ong hau mon|polyp truc trang|sa niem truc trang|tui thua truc trang|rectocele|di vat.*truc trang|rach co that|loet truc trang|hep mieng noi truc trang|ro bang quang truc trang|ro am dao truc trang)'
                ]
            },
            {
                key: 'K40',
                icdCode: 'K40',
                label: 'Thoát vị bẹn & đùi',
                shortLabel: 'Thoát vị bẹn (K40)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: ['(?:thoat vi ben|thoat vi dui)']
            },
            {
                key: 'K42_K44',
                icdCode: 'K42–K44',
                label: 'Thoát vị rốn, vết mổ cũ, thành bụng & khe hoành',
                shortLabel: 'Thoát vị rốn / vết mổ / thành bụng (K42–K44)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: ['(?:thoat vi|nhao thanh bung|khuyet thanh bung)']
            },
            {
                key: 'K80_K83',
                icdCode: 'K80–K83',
                label: 'Sỏi & bệnh lý túi mật – đường mật',
                shortLabel: 'Sỏi & Bệnh lý Túi mật (K80–K83)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: ['(?:tui mat|duong mat|ong mat chu|soi mat|nang gan|ap xe gan)']
            },
            {
                key: 'K35_K56_K65',
                icdCode: 'K35, K56, K65',
                label: 'Cấp cứu bụng (Viêm ruột thừa, Tắc ruột, Thủng tạng rỗng)',
                shortLabel: 'Ruột thừa / Tắc ruột / Cấp cứu (K35–K65)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: [
                    '(?:ruot thua|tac ruot|ban tac ruot|thung da day|thung tang rong|thung ruot|viem phuc mac|xoan dai trang|long ruot|long dai trang|long hoi manh trang|thoat vi noi|hoai tu ruot|xuat huyet tieu hoa|chan thuong bung|go dinh|di vat.*(?:dai trang|hoi trang|xuyen thanh))'
                ]
            },
            {
                key: 'K21_D12_E66_BENIGN',
                icdCode: 'K21–K22, D12, E66',
                label: 'Tiêu hóa trên lành tính, Polyp, Túi thừa, Béo phì & Nang/U lành',
                shortLabel: 'TH trên lành tính / Polyp / Nang (K21–D12)',
                malignancy: 'benign',
                target: 'diag_or_method',
                patterns: [
                    '(?:co that tam vi|trao nguoc|gerd|beo phi|polyp|tui thua|viem dai trang|crohn|viem loet dai|loet da day|hep mon vi|hep hanh ta trang|hep mieng noi thuc quan|hep ta trang|u lanh|nang |u mac treo|lipoma|u mo|buou mo|u thanh bung|u duoi da|u ba|ro ron|viem mo te bao|u nang mong|nieu ron)'
                ]
            },
            {
                key: 'OTHER',
                icdCode: 'Khác',
                label: 'Bệnh lý ngoại khoa khác / cần rà soát',
                shortLabel: 'Ngoại khoa khác',
                malignancy: 'other',
                target: 'fallback',
                patterns: []
            }
        ],
        conditionRules: [
            { key: 'stoma_after_cancer', label: 'Đóng/mở HMNT sau mổ ung thư ĐTT', icdGroup: 'Z43_Z93', malignancy: 'benign', patterns: ['(?:hoi trang ra da|hau mon nhan tao|\\bhmnt\\b|dong hoi trang|tai lap luu thong|dong stoma|sa hmnt)'], requireCancerHistory: true },
            { key: 'stoma_other', label: 'Đóng/mở HMNT lành tính / nguyên nhân khác', icdGroup: 'Z43_Z93', malignancy: 'benign', patterns: ['.*'] },
            { key: 'hemorrhoid_all', label: 'Bệnh trĩ (độ III–IV / hỗn hợp / thuyên tắc)', icdGroup: 'K64', malignancy: 'benign', patterns: ['.*'] },
            { key: 'pilonidal_sinus', label: 'Xoang tổ lông / Rò cùng cụt (Pilonidal)', icdGroup: 'K60_K61_FISTULA', malignancy: 'benign', patterns: ['(?:xoang.*long|pilonidal|ro cung cut|ro vung cung cut|xoang cung cut)'] },
            { key: 'perianal_abscess', label: 'Áp xe cạnh hậu môn', icdGroup: 'K60_K61_FISTULA', malignancy: 'benign', patterns: ['(?:ap xe|apxe|abcess|abscess|viem mu canh hau mon)'] },
            { key: 'anal_fistula', label: 'Rò hậu môn (đơn giản / phức tạp / tái phát)', icdGroup: 'K60_K61_FISTULA', malignancy: 'benign', patterns: ['.*'] },
            { key: 'colon_cancer_sigmoid', label: 'Ung thư đại tràng sigma', icdGroup: 'C18', malignancy: 'malignant', patterns: ['sigma'] },
            { key: 'colon_cancer_right', label: 'Ung thư đại tràng phải / Manh tràng / Góc gan', icdGroup: 'C18', malignancy: 'malignant', patterns: ['(?:phai|manh trang|goc gan|dai trang len)'] },
            { key: 'colon_cancer_left_other', label: 'Ung thư đại tràng trái / Ngang / Góc lách / Khác', icdGroup: 'C18', malignancy: 'malignant', patterns: ['.*'] },
            { key: 'inguinal_hernia', label: 'Thoát vị bẹn (một bên / hai bên / tái phát)', icdGroup: 'K40', malignancy: 'benign', patterns: ['.*'] },
            { key: 'rectal_cancer', label: 'Ung thư trực tràng & ống hậu môn', icdGroup: 'C19_C21', malignancy: 'malignant', patterns: ['.*'] },
            { key: 'gallbladder_biliary', label: 'Sỏi túi mật & Viêm túi mật / Đường mật', icdGroup: 'K80_K83', malignancy: 'benign', patterns: ['.*'] },
            { key: 'upper_gi_other_cancer', label: 'Ung thư dạ dày, thực quản, GIST & TH khác', icdGroup: 'C15_C26_OTHER', malignancy: 'malignant', patterns: ['.*'] },
            { key: 'ventral_umbilical_hernia', label: 'Thoát vị rốn, vết mổ cũ & thành bụng', icdGroup: 'K42_K44', malignancy: 'benign', patterns: ['.*'] },
            { key: 'condyloma_anal', label: 'Condyloma / Sùi mào gà hậu môn', icdGroup: 'A63_0', malignancy: 'benign', patterns: ['.*'] },
            { key: 'benign_anorectal_other', label: 'Nứt kẽ, Hẹp hậu môn, Sa trực tràng – sàn chậu', icdGroup: 'K60_K62_OTHER', malignancy: 'benign', patterns: ['.*'] },
            { key: 'acute_abdomen_appendix', label: 'Viêm ruột thừa, Tắc ruột & Cấp cứu bụng', icdGroup: 'K35_K56_K65', malignancy: 'benign', patterns: ['.*'] },
            { key: 'benign_upper_gi_polyp_cyst', label: 'Co thắt tâm vị, GERD, Polyp, Béo phì & Nang lành', icdGroup: 'K21_D12_E66_BENIGN', malignancy: 'benign', patterns: ['.*'] },
            { key: 'other_surgical', label: 'Bệnh lý ngoại khoa khác', icdGroup: 'OTHER', malignancy: 'other', patterns: ['.*'] }
        ]
    };

    const CLINICAL_AXIS_KEYS = ['colon', 'rectal', 'proctology', 'stoma', 'hernia_wall', 'upper_gi_combined', 'unclassified'];

    function normalizeVi(text) {
        let s = String(text || '').trim().toLowerCase();
        if (!s) return '';
        s = s.replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        s = s
            .replace(/comdyloma/g, 'condyloma')
            .replace(/carcimatosis/g, 'carcinomatosis')
            .replace(/apxe/g, 'ap xe')
            .replace(/hartman /g, 'hartmann ');
        return s.replace(/\s+/g, ' ').trim();
    }

    function compileTaxonomy(taxonomy) {
        const tax = taxonomy || DEFAULT_TAXONOMY;
        return {
            raw: tax,
            ageGroups: tax.ageGroups || [],
            cancerHistRe: new RegExp(tax.cancerHistoryPattern || '(?:\\bk\\b|ung thu)'),
            icdGroups: (tax.icdGroups || []).map(grp => ({
                ...grp,
                _patterns: (grp.patterns || []).map(p => new RegExp(p)),
                _excludeDiag: (grp.excludeDiagPatterns || []).map(p => new RegExp(p))
            })),
            conditionRules: (tax.conditionRules || []).map(rule => ({
                ...rule,
                _patterns: (rule.patterns || []).map(p => new RegExp(p))
            }))
        };
    }

    const _defaultCompiled = compileTaxonomy(DEFAULT_TAXONOMY);

    function resolveApproachSafe(s) {
        if (typeof SurgeryMetrics !== 'undefined' && SurgeryMetrics.resolveApproach) {
            return SurgeryMetrics.resolveApproach(s);
        }
        if (!s) return 'unknown';
        const a = String(s.approachType || '').trim();
        if (a === 'mo' || a === 'noisoi' || a === 'robot' || a === 'nsth') return a;
        if (!a && String(s.surgeryType || '').trim() === 'robot') return 'robot';
        return 'unknown';
    }

    function resolveTypeSafe(s) {
        if (typeof SurgeryMetrics !== 'undefined' && SurgeryMetrics.resolveSurgeryType) {
            return SurgeryMetrics.resolveSurgeryType(s);
        }
        if (!s) return 'unknown';
        const t = String(s.surgeryType || '').trim();
        if (t === 'yeucau' || t === 'chuongtrinh' || t === 'bankhan' || t === 'robot') return t;
        if (!t && String(s.approachType || '').trim() === 'robot') return 'robot';
        return 'unknown';
    }

    function ageGroupFor(age, ageGroups) {
        if (age === null || age === undefined || Number.isNaN(age)) return 'unknown';
        for (const g of ageGroups) {
            if (age >= g.min && age <= g.max) return g.key;
        }
        return 'unknown';
    }

    function classifySurgery(s, opts = {}) {
        const compiled = opts.compiled || _defaultCompiled;
        const axisClassifier = opts.axisClassifier || (typeof SurgeryStatsPage !== 'undefined' && SurgeryStatsPage.classifySurgery ? (rec => SurgeryStatsPage.classifySurgery(rec)) : null);
        const refYear = opts.refYear || 2026;

        const diagNorm = normalizeVi(s && s.diagnosis);
        const methodNorm = normalizeVi(s && s.method);
        const dmNorm = `${diagNorm} | ${methodNorm}`;
        const hasCancerHistory = compiled.cancerHistRe.test(diagNorm);

        let matchedGrp = null;
        for (const grp of compiled.icdGroups) {
            if (grp.target === 'fallback') {
                matchedGrp = grp;
                break;
            }
            if (grp._excludeDiag.length && grp._excludeDiag.some(rx => rx.test(diagNorm))) {
                continue;
            }
            const haystack = grp.target === 'diag' ? diagNorm : dmNorm;
            if (grp._patterns.some(rx => rx.test(haystack))) {
                matchedGrp = grp;
                break;
            }
        }
        if (!matchedGrp) {
            matchedGrp = compiled.icdGroups[compiled.icdGroups.length - 1];
        }

        let matchedCond = null;
        for (const rule of compiled.conditionRules) {
            if (rule.icdGroup !== matchedGrp.key) continue;
            if (rule.requireCancerHistory && !hasCancerHistory) continue;
            if (rule._patterns.some(rx => rx.test(dmNorm))) {
                matchedCond = rule;
                break;
            }
        }
        if (!matchedCond) {
            matchedCond = { key: matchedGrp.key.toLowerCase(), label: matchedGrp.label, malignancy: matchedGrp.malignancy };
        }

        let age = null;
        const byInt = parseInt(s && s.birthYear, 10);
        const sDate = String((s && s.date) || '');
        const caseYear = /^\d{4}/.test(sDate) ? parseInt(sDate.slice(0, 4), 10) : refYear;
        if (!Number.isNaN(byInt) && byInt >= 1900 && byInt <= caseYear) {
            age = caseYear - byInt;
        }

        return {
            icdGroup: matchedGrp.key,
            icdCode: matchedGrp.icdCode,
            icdLabel: matchedGrp.label,
            shortLabel: matchedGrp.shortLabel,
            malignancy: matchedGrp.malignancy,
            conditionKey: matchedCond.key,
            conditionLabel: matchedCond.label,
            hasCancerHistory,
            clinicalAxis: axisClassifier ? axisClassifier(s) : 'unclassified',
            approach: resolveApproachSafe(s),
            surgeryType: resolveTypeSafe(s),
            age,
            ageGroup: ageGroupFor(age, compiled.ageGroups),
            date: sDate.slice(0, 10)
        };
    }

    function _pct(part, whole) {
        return whole > 0 ? Number(((part * 100) / whole).toFixed(1)) : 0;
    }

    function aggregate(surgeries, opts = {}) {
        const list = Array.isArray(surgeries) ? surgeries : [];
        const compiled = opts.compiled || _defaultCompiled;
        const malignancyFilter = opts.malignancyFilter || 'all';

        const recordsWithMeta = list.map(raw => ({
            raw,
            cls: classifySurgery(raw, opts)
        }));

        const totalAll = recordsWithMeta.length;
        const malignantAll = recordsWithMeta.filter(x => x.cls.malignancy === 'malignant').length;
        const benignAll = recordsWithMeta.filter(x => x.cls.malignancy === 'benign').length;
        const otherAll = recordsWithMeta.filter(x => x.cls.malignancy === 'other').length;

        const filtered = malignancyFilter === 'all'
            ? recordsWithMeta
            : recordsWithMeta.filter(x => x.cls.malignancy === malignancyFilter);

        const total = filtered.length;
        let malignantCount = 0;
        let benignCount = 0;
        let otherCount = 0;
        let stomaCancerHistoryCount = 0;
        let genderFilledCount = 0;
        const ages = [];

        const byApproach = { noisoi: 0, robot: 0, mo: 0, nsth: 0, unknown: 0 };
        const byType = { yeucau: 0, chuongtrinh: 0, robot: 0, bankhan: 0, unknown: 0 };
        const icdMap = {};
        for (const grp of compiled.raw.icdGroups || []) {
            icdMap[grp.key] = {
                key: grp.key,
                icdCode: grp.icdCode,
                label: grp.label,
                shortLabel: grp.shortLabel,
                malignancy: grp.malignancy,
                count: 0,
                pct: 0,
                noisoi: 0,
                robot: 0,
                mo: 0,
                nsth: 0,
                unknownApproach: 0,
                misCount: 0,
                misPct: 0,
                axes: Object.fromEntries(CLINICAL_AXIS_KEYS.map(k => [k, 0])),
                ages: [],
                cancerHistoryCount: 0,
                cases: []
            };
        }

        const condMap = {};
        const ageMap = {};
        for (const g of compiled.ageGroups) {
            ageMap[g.key] = { key: g.key, label: g.label, total: 0, malignant: 0, benign: 0, other: 0 };
        }
        ageMap.unknown = { key: 'unknown', label: 'Chưa rõ tuổi', total: 0, malignant: 0, benign: 0, other: 0 };
        const monthMap = {};

        for (const { raw, cls } of filtered) {
            if (cls.malignancy === 'malignant') malignantCount++;
            else if (cls.malignancy === 'benign') benignCount++;
            else otherCount++;

            if (cls.icdGroup === 'Z43_Z93' && cls.hasCancerHistory) stomaCancerHistoryCount++;
            if (String(raw && raw.gender || '').trim()) genderFilledCount++;
            if (cls.age !== null) ages.push(cls.age);

            byApproach[cls.approach] = (byApproach[cls.approach] || 0) + 1;
            byType[cls.surgeryType] = (byType[cls.surgeryType] || 0) + 1;

            const g = icdMap[cls.icdGroup];
            if (g) {
                g.count++;
                if (cls.approach === 'noisoi' || cls.approach === 'robot' || cls.approach === 'mo' || cls.approach === 'nsth') {
                    g[cls.approach]++;
                } else {
                    g.unknownApproach++;
                }
                if (cls.approach === 'noisoi' || cls.approach === 'robot') g.misCount++;
                g.axes[cls.clinicalAxis] = (g.axes[cls.clinicalAxis] || 0) + 1;
                if (cls.age !== null) g.ages.push(cls.age);
                if (cls.hasCancerHistory) g.cancerHistoryCount++;
                g.cases.push({ raw, cls });
            }

            if (!condMap[cls.conditionKey]) {
                condMap[cls.conditionKey] = {
                    key: cls.conditionKey,
                    label: cls.conditionLabel,
                    icdGroup: cls.icdGroup,
                    icdCode: cls.icdCode,
                    malignancy: cls.malignancy,
                    count: 0,
                    pct: 0,
                    noisoi: 0,
                    robot: 0,
                    mo: 0,
                    nsth: 0,
                    misCount: 0,
                    misPct: 0,
                    ages: []
                };
            }
            const cm = condMap[cls.conditionKey];
            cm.count++;
            if (cls.approach === 'noisoi' || cls.approach === 'robot' || cls.approach === 'mo' || cls.approach === 'nsth') {
                cm[cls.approach]++;
            }
            if (cls.approach === 'noisoi' || cls.approach === 'robot') cm.misCount++;
            if (cls.age !== null) cm.ages.push(cls.age);

            const ag = ageMap[cls.ageGroup] || ageMap.unknown;
            ag.total++;
            ag[cls.malignancy] = (ag[cls.malignancy] || 0) + 1;

            const ym = cls.date.slice(0, 7);
            if (ym && /^\d{4}-\d{2}$/.test(ym)) {
                if (!monthMap[ym]) {
                    monthMap[ym] = {
                        monthKey: ym,
                        monthLabel: `T${parseInt(ym.slice(5, 7), 10)}/${ym.slice(0, 4)}`,
                        total: 0,
                        malignant: 0,
                        benign: 0,
                        other: 0,
                        misCount: 0,
                        robot: 0,
                        noisoi: 0,
                        mo: 0,
                        nsth: 0
                    };
                }
                const mm = monthMap[ym];
                mm.total++;
                mm[cls.malignancy] = (mm[cls.malignancy] || 0) + 1;
                if (cls.approach === 'noisoi' || cls.approach === 'robot') mm.misCount++;
                if (cls.approach === 'noisoi' || cls.approach === 'robot' || cls.approach === 'mo' || cls.approach === 'nsth') {
                    mm[cls.approach]++;
                }
            }
        }

        const sortedAges = [...ages].sort((a, b) => a - b);
        let medianAge = null;
        if (sortedAges.length) {
            const mid = Math.floor(sortedAges.length / 2);
            medianAge = sortedAges.length % 2 !== 0
                ? sortedAges[mid]
                : Number(((sortedAges[mid - 1] + sortedAges[mid]) / 2).toFixed(1));
        }
        const meanAge = ages.length ? Number((ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1)) : null;
        const misCount = byApproach.noisoi + byApproach.robot;

        const byIcdGroup = Object.values(icdMap)
            .filter(g => g.count > 0)
            .map(g => {
                const mAge = g.ages.length ? Number((g.ages.reduce((a, b) => a + b, 0) / g.ages.length).toFixed(1)) : null;
                return {
                    ...g,
                    pct: _pct(g.count, total),
                    misPct: _pct(g.misCount, g.count),
                    meanAge: mAge
                };
            })
            .sort((a, b) => {
                if (a.key === 'OTHER' && b.key !== 'OTHER') return 1;
                if (b.key === 'OTHER' && a.key !== 'OTHER') return -1;
                return b.count - a.count;
            });

        const topConditions = Object.values(condMap)
            .map(c => ({
                ...c,
                pct: _pct(c.count, total),
                misPct: _pct(c.misCount, c.count),
                meanAge: c.ages.length ? Number((c.ages.reduce((a, b) => a + b, 0) / c.ages.length).toFixed(1)) : null
            }))
            .sort((a, b) => {
                if (a.key === 'other_surgical' && b.key !== 'other_surgical') return 1;
                if (b.key === 'other_surgical' && a.key !== 'other_surgical') return -1;
                return b.count - a.count;
            });

        const byAgeGroup = [...compiled.ageGroups, { key: 'unknown', label: 'Chưa rõ tuổi' }]
            .map(g => ageMap[g.key])
            .filter(ag => ag && (ag.key !== 'unknown' || ag.total > 0))
            .map(ag => ({
                ...ag,
                pct: _pct(ag.total, total),
                malignantPct: _pct(ag.malignant, ag.total)
            }));

        const byMonth = Object.keys(monthMap)
            .sort()
            .map(ym => {
                const mm = monthMap[ym];
                return {
                    ...mm,
                    misPct: _pct(mm.misCount, mm.total),
                    malignantPct: _pct(mm.malignant, mm.total)
                };
            });

        return {
            taxonomyVersion: compiled.raw.version || '2026.1',
            totalAll,
            malignantAll,
            benignAll,
            otherAll,
            total,
            malignantCount,
            malignantPct: _pct(malignantCount, total),
            benignCount,
            benignPct: _pct(benignCount, total),
            otherCount,
            otherPct: _pct(otherCount, total),
            classifiedCount: total - otherCount,
            classifiedPct: _pct(total - otherCount, total),
            stomaCancerHistoryCount,
            genderFilledCount,
            ageValidCount: ages.length,
            medianAge,
            meanAge,
            misCount,
            misPct: _pct(misCount, total),
            byApproach,
            byType,
            byIcdGroup,
            topConditions,
            byAgeGroup,
            byMonth
        };
    }

    function exportExcelWorkbook(summary, periodLabel, filenamePrefix = 'MoHinhBenhTat_PTDTT') {
        if (typeof XLSX === 'undefined') {
            throw new Error('Thư viện SheetJS (XLSX) chưa sẵn sàng');
        }
        const wb = XLSX.utils.book_new();

        // Sheet 1: Tong quan
        const ws1Data = [
            ['BÁO CÁO MÔ HÌNH BỆNH TẬT PHẪU THUẬT — KHOA PT ĐẠI TRỰC TRÀNG'],
            ['Khung thời gian', periodLabel || ''],
            ['Tổng số ca phân tích', summary.total],
            ['Nhóm bệnh Ác tính (Ung thư)', summary.malignantCount, `${summary.malignantPct}%`],
            ['Nhóm bệnh Lành tính', summary.benignCount, `${summary.benignPct}%`],
            ['Chưa phân loại / Khác', summary.otherCount, `${summary.otherPct}%`],
            ['Độ phủ phân loại ICD-10', `${summary.classifiedPct}%`],
            ['Ca đóng/mở HMNT có tiền sử ung thư ĐTT', summary.stomaCancerHistoryCount],
            ['Tỷ lệ phẫu thuật xâm lấn tối thiểu (MIS)', summary.misCount, `${summary.misPct}%`],
            ['Tuổi trung vị / Trung bình', `${summary.medianAge ?? '—'} / ${summary.meanAge ?? '—'}`],
            ['Ghi chú dữ liệu giới tính', `Trường giới tính chỉ có ${summary.genderFilledCount}/${summary.total} ca (không đủ cơ sở vẽ cơ cấu giới tính)`]
        ];
        const ws1 = XLSX.utils.aoa_to_sheet(ws1Data);
        ws1['!cols'] = [{ wch: 42 }, { wch: 24 }, { wch: 16 }];
        XLSX.utils.book_append_sheet(wb, ws1, 'TongQuan');

        // Sheet 2: Nhom benh ICD-10 x 6 Truc & Duong mo
        const ws2Rows = [[
            'STT', 'Mã ICD-10', 'Nhóm bệnh lý', 'Phân loại', 'Tổng ca', 'Tỷ trọng (%)',
            'Nội soi', 'Robot', 'Mổ mở', 'TSM/NSTH', 'Tỷ lệ MIS (%)', 'Tuổi TB',
            'Trục 1: ĐT', 'Trục 2: TT', 'Trục 3: HM', 'Trục 4: HMNT', 'Trục 5: TV', 'Trục 6: TH trên'
        ]];
        (summary.byIcdGroup || []).forEach((g, idx) => {
            const malLbl = g.malignancy === 'malignant' ? 'Ác tính' : (g.malignancy === 'benign' ? 'Lành tính' : 'Khác');
            ws2Rows.push([
                idx + 1, g.icdCode, g.label, malLbl, g.count, g.pct,
                g.noisoi, g.robot, g.mo, g.nsth, g.misPct, g.meanAge ?? '',
                g.axes.colon || 0, g.axes.rectal || 0, g.axes.proctology || 0,
                g.axes.stoma || 0, g.axes.hernia_wall || 0, g.axes.upper_gi_combined || 0
            ]);
        });
        const ws2 = XLSX.utils.aoa_to_sheet(ws2Rows);
        ws2['!cols'] = [
            { wch: 5 }, { wch: 16 }, { wch: 40 }, { wch: 11 }, { wch: 9 }, { wch: 12 },
            { wch: 9 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 9 },
            { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 11 }, { wch: 10 }, { wch: 12 }
        ];
        XLSX.utils.book_append_sheet(wb, ws2, 'NhomBenh_ICD10');

        // Sheet 3: Top Mat Benh
        const ws3Rows = [['STT', 'Mặt bệnh chuẩn hóa', 'Mã ICD-10', 'Tính chất', 'Số ca', 'Tỷ trọng (%)', 'Nội soi', 'Robot', 'Mổ mở', 'Tỷ lệ MIS (%)', 'Tuổi TB']];
        (summary.topConditions || []).forEach((c, idx) => {
            const malLbl = c.malignancy === 'malignant' ? 'Ác tính' : (c.malignancy === 'benign' ? 'Lành tính' : 'Khác');
            ws3Rows.push([idx + 1, c.label, c.icdCode, malLbl, c.count, c.pct, c.noisoi, c.robot, c.mo, c.misPct, c.meanAge ?? '']);
        });
        const ws3 = XLSX.utils.aoa_to_sheet(ws3Rows);
        ws3['!cols'] = [{ wch: 5 }, { wch: 42 }, { wch: 15 }, { wch: 11 }, { wch: 9 }, { wch: 12 }, { wch: 9 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 9 }];
        XLSX.utils.book_append_sheet(wb, ws3, 'TopMatBenh');

        // Sheet 4: Nhom tuoi
        const ws4Rows = [['Nhóm tuổi', 'Tổng ca', 'Tỷ trọng (%)', 'Ác tính (K)', 'Lành tính', 'Khác', 'Tỷ lệ Ác tính trong nhóm (%)']];
        (summary.byAgeGroup || []).forEach(a => {
            ws4Rows.push([a.label, a.total, a.pct, a.malignant, a.benign, a.other, a.malignantPct]);
        });
        const ws4 = XLSX.utils.aoa_to_sheet(ws4Rows);
        ws4['!cols'] = [{ wch: 22 }, { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 24 }];
        XLSX.utils.book_append_sheet(wb, ws4, 'NhomTuoi');

        // Sheet 5: Xu huong thang
        const ws5Rows = [['Tháng', 'Tổng ca', 'Ác tính (K)', 'Lành tính', 'Khác', 'Tỷ lệ Ác tính (%)', 'Nội soi', 'Robot', 'Mổ mở', 'TSM/NSTH', 'Tỷ lệ MIS (%)']];
        (summary.byMonth || []).forEach(m => {
            ws5Rows.push([m.monthLabel, m.total, m.malignant, m.benign, m.other, m.malignantPct, m.noisoi, m.robot, m.mo, m.nsth, m.misPct]);
        });
        const ws5 = XLSX.utils.aoa_to_sheet(ws5Rows);
        ws5['!cols'] = [{ wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 16 }, { wch: 9 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 14 }];
        XLSX.utils.book_append_sheet(wb, ws5, 'XuHuongThang');

        const safeStamp = new Date().toISOString().slice(0, 10);
        XLSX.writeFile(wb, `${filenamePrefix}_${safeStamp}.xlsx`);
    }

    const api = {
        DEFAULT_TAXONOMY,
        normalizeVi,
        compileTaxonomy,
        classifySurgery,
        aggregate,
        exportExcelWorkbook
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.DiseaseModelEngine = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
