// ===== DISEASE MODEL ENGINE — SSoT Taxonomy Classifier (ICD-10 x 6 Clinical Axes) =====
// Mirrors scripts/disease_model_engine.py & data/disease_taxonomy_2026.json (100% parity).
(function (root) {
    'use strict';

    function loadDefaultTaxonomy() {
        if (root && root.DISEASE_TAXONOMY_2026) {
            return root.DISEASE_TAXONOMY_2026;
        }
        if (typeof require === 'function') {
            try {
                return require('../data/disease_taxonomy_2026.json');
            } catch (_) {
                return require('./disease-taxonomy.generated.js');
            }
        }
        throw new Error('DISEASE_TAXONOMY_2026 chưa được nạp trước disease-model.js');
    }

    const TAXONOMY = loadDefaultTaxonomy();

    const CLINICAL_AXIS_KEYS = ['colon', 'rectal', 'proctology', 'stoma', 'hernia_wall', 'upper_gi_combined', 'unclassified'];

    function normalizeVi(text, typoReplacements) {
        let s = String(text || '').trim().toLowerCase();
        if (!s) return '';
        s = s.replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const reps = Array.isArray(typoReplacements) ? typoReplacements : (TAXONOMY.typoReplacements || []);
        for (const pair of reps) {
            if (Array.isArray(pair) && pair.length >= 2) {
                s = s.split(String(pair[0])).join(String(pair[1]));
            }
        }
        s = s.replace(/\bhartman\b/g, 'hartmann');
        return s.replace(/\s+/g, ' ').trim();
    }

    function normalizeGender(rawVal) {
        const g = normalizeVi(rawVal);
        if (g === 'nam' || g === 'm' || g === 'male') return 'male';
        if (g === 'nu' || g === 'f' || g === 'female') return 'female';
        return 'unknown';
    }

    function genderLabelFor(gKey) {
        if (gKey === 'male') return 'Nam';
        if (gKey === 'female') return 'Nữ';
        return 'Chưa rõ';
    }

    function _genderMetrics(male, female, unknown) {
        const m = Number(male) || 0;
        const f = Number(female) || 0;
        const u = Number(unknown) || 0;
        const valid = m + f;
        const total = valid + u;
        const ratio = (m > 0 && f > 0) ? Number((m / f).toFixed(2)) : null;
        const ratioText = ratio !== null
            ? `${ratio.toFixed(2)}:1`
            : (m > 0 ? 'Chỉ Nam' : (f > 0 ? 'Chỉ Nữ' : '—'));
        return {
            male: m,
            female: f,
            unknown: u,
            genderValidCount: valid,
            genderCoveragePct: _pct(valid, total),
            malePct: _pct(m, valid),
            femalePct: _pct(f, valid),
            maleFemaleRatio: ratio,
            maleFemaleRatioText: ratioText
        };
    }

    function stripPastHistoryClauses(diagNorm, splitRe, clauseRe) {
        if (!diagNorm || !splitRe || !clauseRe) return diagNorm;
        const parts = diagNorm.split(splitRe);
        if (parts.length <= 1) return diagNorm;
        const kept = parts.filter((p, idx) => !(idx > 0 && clauseRe.test(p)));
        return kept.length ? kept.join(' / ') : diagNorm;
    }

    function compileTaxonomy(taxonomy) {
        const tax = taxonomy || TAXONOMY;
        const icdGroups = (tax.icdGroups || []).map(grp => ({
            ...grp,
            _patterns: (grp.patterns || []).map(p => new RegExp(p)),
            _diagPatterns: (grp.diagPatterns || []).map(p => new RegExp(p)),
            _methodPatterns: (grp.methodPatterns || []).map(p => new RegExp(p)),
            _excludeDiag: (grp.excludeDiagPatterns || []).map(p => new RegExp(p)),
            _excludeMethod: (grp.excludeMethodPatterns || []).map(p => new RegExp(p)),
            _excludeDm: (grp.excludeDmPatterns || []).map(p => new RegExp(p))
        }));
        const grpByKey = Object.fromEntries(icdGroups.map(g => [g.key, g]));
        return {
            raw: tax,
            ageGroups: tax.ageGroups || [],
            typoReplacements: tax.typoReplacements || [],
            pastHistorySplitRe: tax.pastHistorySplitPattern ? new RegExp(tax.pastHistorySplitPattern) : null,
            pastHistoryClauseRe: tax.pastHistoryClausePattern ? new RegExp(tax.pastHistoryClausePattern) : null,
            cancerHistRe: new RegExp(tax.cancerHistoryPattern || '(?:\\bk\\b|ung thu)'),
            icdGroups,
            grpByKey,
            conditionRules: (tax.conditionRules || []).map(rule => ({
                ...rule,
                _patterns: (rule.patterns || []).map(p => new RegExp(p))
            }))
        };
    }

    const _defaultCompiled = compileTaxonomy(TAXONOMY);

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

    function resolvePathologyOverride(s) {
        if (!s) return { override: null, norm: '' };
        const rawGpb = s.pathologyResult || s.gpbResult || s.pathology || s.gpb || '';
        const gpbNorm = normalizeVi(rawGpb);
        if (!gpbNorm) return { override: null, norm: '' };
        if (/(?:khong (?:thay |co )?(?:te bao )?ac tinh|khong phai ung thu|am tinh voi ac tinh)/.test(gpbNorm)) {
            return { override: 'benign', norm: gpbNorm };
        }
        if (/(?:\bac tinh\b|ung thu|carcinom[a-z]*|adenocarcinoma|\bgist\b|sarcom[a-z]*|lymphom[a-z]*|\bnet\b|u than kinh noi tiet|di can)/.test(gpbNorm)) {
            return { override: 'malignant', norm: gpbNorm };
        }
        if (/(?:lanh tinh|polyp tang san|u tuyen|lipoma|u mo|nang lanh|viem man|viem cap|am tinh)/.test(gpbNorm)) {
            return { override: 'benign', norm: gpbNorm };
        }
        return { override: null, norm: gpbNorm };
    }

    function classifySurgery(s, opts = {}) {
        const compiled = (opts && opts.icdGroups) ? opts : (opts.compiled || _defaultCompiled);
        const axisClassifier = opts.axisClassifier || (typeof SurgeryStatsPage !== 'undefined' && SurgeryStatsPage.classifySurgery ? (rec => SurgeryStatsPage.classifySurgery(rec)) : null);
        const refYear = opts.refYear || 2026;

        const diagNorm = normalizeVi(s && s.diagnosis, compiled.typoReplacements);
        const methodNorm = normalizeVi(s && s.method, compiled.typoReplacements);
        const dmNorm = `${diagNorm} | ${methodNorm}`;
        const activeDiag = stripPastHistoryClauses(diagNorm, compiled.pastHistorySplitRe, compiled.pastHistoryClauseRe);
        const activeDmNorm = `${activeDiag} | ${methodNorm}`;
        const hasCancerHistory = compiled.cancerHistRe.test(diagNorm);

        let matchedGrp = null;
        for (const grp of compiled.icdGroups) {
            if (grp.target === 'fallback') {
                matchedGrp = grp;
                break;
            }
            const matchDiag = grp._diagPatterns.some(rx => rx.test(diagNorm));
            const matchMethod = grp._methodPatterns.some(rx => rx.test(methodNorm));
            let baseMatch = matchDiag || matchMethod;
            if (grp._patterns.length) {
                const haystack = grp.target === 'diag' ? diagNorm : (grp.target === 'active_dm' ? activeDmNorm : dmNorm);
                if (grp._patterns.some(rx => rx.test(haystack))) {
                    baseMatch = true;
                }
            }
            if (!baseMatch) continue;

            const exclDiag = grp._excludeDiag.some(rx => rx.test(diagNorm));
            const exclMethod = grp._excludeMethod.some(rx => rx.test(methodNorm));
            const exclDm = (grp._excludeDm || []).some(rx => rx.test(dmNorm));
            if (exclMethod || exclDm) continue;
            if (exclDiag && !matchMethod) continue;

            matchedGrp = grp;
            break;
        }
        if (!matchedGrp) {
            matchedGrp = compiled.icdGroups[compiled.icdGroups.length - 1];
        }

        if (matchedGrp.key === 'D37_D48') {
            const gpbInfo = resolvePathologyOverride(s);
            if (gpbInfo.override === 'malignant') {
                if (/(?:gist|sarcom[a-z]*|lymphom[a-z]*)/.test(gpbInfo.norm)) {
                    matchedGrp = (compiled.grpByKey && compiled.grpByKey.C15_C26_OTHER) || matchedGrp;
                } else if (/(?:truc trang|ong hau mon)/.test(dmNorm)) {
                    matchedGrp = (compiled.grpByKey && compiled.grpByKey.C19_C21) || matchedGrp;
                } else if (/(?:dai trang|manh trang|sigma|goc gan|goc lach)/.test(dmNorm)) {
                    matchedGrp = (compiled.grpByKey && compiled.grpByKey.C18) || matchedGrp;
                } else {
                    matchedGrp = (compiled.grpByKey && compiled.grpByKey.C15_C26_OTHER) || matchedGrp;
                }
            } else if (gpbInfo.override === 'benign') {
                matchedGrp = (compiled.grpByKey && compiled.grpByKey.K21_D12_E66_BENIGN) || matchedGrp;
            }
        }

        let matchedCond = null;
        for (const rule of compiled.conditionRules) {
            if (rule.icdGroup !== matchedGrp.key) continue;
            if (rule.requireCancerHistory && !hasCancerHistory) continue;
            const condHaystack = rule.target === 'diag' ? diagNorm : dmNorm;
            if (rule._patterns.some(rx => rx.test(condHaystack))) {
                matchedCond = rule;
                break;
            }
        }
        if (!matchedCond) {
            matchedCond = { key: matchedGrp.key.toLowerCase(), label: matchedGrp.label, icdCode: matchedGrp.icdCode, malignancy: matchedGrp.malignancy };
        }

        let age = null;
        const byInt = parseInt(s && s.birthYear, 10);
        const sDate = String((s && s.date) || '');
        const caseYear = /^\d{4}/.test(sDate) ? parseInt(sDate.slice(0, 4), 10) : refYear;
        if (!Number.isNaN(byInt) && byInt >= 1900 && byInt <= caseYear) {
            age = caseYear - byInt;
        }

        const gender = normalizeGender(s && s.gender);
        return {
            icdGroup: matchedGrp.key,
            icdCode: matchedGrp.icdCode,
            icdLabel: matchedGrp.label,
            shortLabel: matchedGrp.shortLabel,
            malignancy: matchedGrp.malignancy,
            conditionKey: matchedCond.key,
            conditionLabel: matchedCond.label,
            conditionIcdCode: matchedCond.icdCode || matchedGrp.icdCode,
            hasCancerHistory,
            clinicalAxis: axisClassifier ? axisClassifier(s) : 'unclassified',
            approach: resolveApproachSafe(s),
            surgeryType: resolveTypeSafe(s),
            gender,
            genderLabel: genderLabelFor(gender),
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
        const genderFilter = opts.genderFilter || 'all';

        const recordsWithMeta = list.map(raw => ({
            raw,
            cls: classifySurgery(raw, opts)
        }));

        const genderScoped = genderFilter === 'all'
            ? recordsWithMeta
            : recordsWithMeta.filter(x => x.cls.gender === genderFilter);

        const totalAll = genderScoped.length;
        const malignantAll = genderScoped.filter(x => x.cls.malignancy === 'malignant').length;
        const benignAll = genderScoped.filter(x => x.cls.malignancy === 'benign').length;
        const suspectedAll = genderScoped.filter(x => x.cls.malignancy === 'suspected').length;
        const malignantInclSuspectedAll = malignantAll + suspectedAll;
        const malignantInclSuspectedAllPct = _pct(malignantInclSuspectedAll, totalAll);
        const otherAll = genderScoped.filter(x => x.cls.malignancy === 'other').length;

        const malScoped = malignancyFilter === 'all'
            ? recordsWithMeta
            : recordsWithMeta.filter(x => x.cls.malignancy === malignancyFilter);
        const genderFilterCounts = {
            all: malScoped.length,
            male: malScoped.filter(x => x.cls.gender === 'male').length,
            female: malScoped.filter(x => x.cls.gender === 'female').length,
            unknown: malScoped.filter(x => x.cls.gender === 'unknown').length
        };

        const filtered = malignancyFilter === 'all'
            ? genderScoped
            : genderScoped.filter(x => x.cls.malignancy === malignancyFilter);

        const total = filtered.length;
        let malignantCount = 0;
        let benignCount = 0;
        let suspectedCount = 0;
        let otherCount = 0;
        let stomaCancerHistoryCount = 0;
        let maleCount = 0;
        let femaleCount = 0;
        let unknownGenderCount = 0;
        const ages = [];

        const malGenderOrder = [
            { key: 'malignant', label: 'Ác tính xác định' },
            { key: 'suspected', label: 'Nghi ác – chưa GPB' },
            { key: 'benign', label: 'Lành tính' },
            { key: 'other', label: 'Khác' }
        ];
        const malGenderMap = Object.fromEntries(malGenderOrder.map(it => [
            it.key, { key: it.key, label: it.label, total: 0, male: 0, female: 0, unknown: 0 }
        ]));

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
                male: 0,
                female: 0,
                unknown: 0,
                axes: Object.fromEntries(CLINICAL_AXIS_KEYS.map(k => [k, 0])),
                ages: [],
                cancerHistoryCount: 0,
                cases: []
            };
        }

        const condMap = {};
        const ageMap = {};
        for (const g of compiled.ageGroups) {
            ageMap[g.key] = { key: g.key, label: g.label, total: 0, malignant: 0, benign: 0, suspected: 0, other: 0, male: 0, female: 0, unknown: 0 };
        }
        ageMap.unknown = { key: 'unknown', label: 'Chưa rõ tuổi', total: 0, malignant: 0, benign: 0, suspected: 0, other: 0, male: 0, female: 0, unknown: 0 };
        const monthMap = {};

        for (const { raw, cls } of filtered) {
            if (cls.malignancy === 'malignant') malignantCount++;
            else if (cls.malignancy === 'benign') benignCount++;
            else if (cls.malignancy === 'suspected') suspectedCount++;
            else otherCount++;

            if (cls.icdGroup === 'Z43_Z93' && cls.hasCancerHistory) stomaCancerHistoryCount++;
            const gKey = cls.gender || normalizeGender(raw && raw.gender);
            if (gKey === 'male') maleCount++;
            else if (gKey === 'female') femaleCount++;
            else unknownGenderCount++;

            const mgBucket = malGenderMap[cls.malignancy] || malGenderMap.other;
            mgBucket.total++;
            mgBucket[gKey] = (mgBucket[gKey] || 0) + 1;

            if (cls.age !== null) ages.push(cls.age);

            byApproach[cls.approach] = (byApproach[cls.approach] || 0) + 1;
            byType[cls.surgeryType] = (byType[cls.surgeryType] || 0) + 1;

            const g = icdMap[cls.icdGroup];
            if (g) {
                g.count++;
                g[gKey] = (g[gKey] || 0) + 1;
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
                    icdCode: cls.conditionIcdCode || cls.icdCode,
                    malignancy: cls.malignancy,
                    count: 0,
                    pct: 0,
                    noisoi: 0,
                    robot: 0,
                    mo: 0,
                    nsth: 0,
                    misCount: 0,
                    misPct: 0,
                    male: 0,
                    female: 0,
                    unknown: 0,
                    ages: [],
                    cases: []
                };
            }
            const cm = condMap[cls.conditionKey];
            cm.count++;
            cm[gKey] = (cm[gKey] || 0) + 1;
            if (cls.approach === 'noisoi' || cls.approach === 'robot' || cls.approach === 'mo' || cls.approach === 'nsth') {
                cm[cls.approach]++;
            }
            if (cls.approach === 'noisoi' || cls.approach === 'robot') cm.misCount++;
            if (cls.age !== null) cm.ages.push(cls.age);
            cm.cases.push({ raw, cls });

            const ag = ageMap[cls.ageGroup] || ageMap.unknown;
            ag.total++;
            ag[cls.malignancy] = (ag[cls.malignancy] || 0) + 1;
            ag[gKey] = (ag[gKey] || 0) + 1;

            const ym = cls.date.slice(0, 7);
            if (ym && /^\d{4}-\d{2}$/.test(ym)) {
                if (!monthMap[ym]) {
                    monthMap[ym] = {
                        monthKey: ym,
                        monthLabel: `T${parseInt(ym.slice(5, 7), 10)}/${ym.slice(0, 4)}`,
                        total: 0,
                        malignant: 0,
                        benign: 0,
                        suspected: 0,
                        other: 0,
                        misCount: 0,
                        robot: 0,
                        noisoi: 0,
                        mo: 0,
                        nsth: 0,
                        male: 0,
                        female: 0,
                        unknown: 0
                    };
                }
                const mm = monthMap[ym];
                mm.total++;
                mm[cls.malignancy] = (mm[cls.malignancy] || 0) + 1;
                mm[gKey] = (mm[gKey] || 0) + 1;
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
                    ..._genderMetrics(g.male, g.female, g.unknown),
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
                ..._genderMetrics(c.male, c.female, c.unknown),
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
                ..._genderMetrics(ag.male, ag.female, ag.unknown),
                pct: _pct(ag.total, total),
                malignantPct: _pct(ag.malignant, ag.total)
            }));

        const byMonth = Object.keys(monthMap)
            .sort()
            .map(ym => {
                const mm = monthMap[ym];
                return {
                    ...mm,
                    ..._genderMetrics(mm.male, mm.female, mm.unknown),
                    misPct: _pct(mm.misCount, mm.total),
                    malignantPct: _pct(mm.malignant, mm.total)
                };
            });

        const byMalignancyGender = malGenderOrder.map(it => {
            const b = malGenderMap[it.key];
            return {
                key: b.key,
                label: b.label,
                total: b.total,
                ..._genderMetrics(b.male, b.female, b.unknown)
            };
        });

        const gTop = _genderMetrics(maleCount, femaleCount, unknownGenderCount);
        const malignantInclSuspectedCount = malignantCount + suspectedCount;
        return {
            taxonomyVersion: compiled.raw.version || '2026.5',
            malignancyFilter,
            genderFilter,
            genderFilterCounts,
            totalAll,
            malignantAll,
            benignAll,
            suspectedAll,
            malignantInclSuspectedAll,
            malignantInclSuspectedAllPct,
            otherAll,
            total,
            malignantCount,
            malignantPct: _pct(malignantCount, total),
            benignCount,
            benignPct: _pct(benignCount, total),
            suspectedCount,
            suspectedPct: _pct(suspectedCount, total),
            malignantInclSuspectedCount,
            malignantInclSuspectedPct: _pct(malignantInclSuspectedCount, total),
            otherCount,
            otherPct: _pct(otherCount, total),
            classifiedCount: total - otherCount,
            classifiedPct: _pct(total - otherCount, total),
            stomaCancerHistoryCount,
            genderFilledCount: gTop.genderValidCount,
            genderCoveragePct: gTop.genderCoveragePct,
            maleCount: gTop.male,
            femaleCount: gTop.female,
            unknownGenderCount: gTop.unknown,
            malePct: gTop.malePct,
            femalePct: gTop.femalePct,
            maleFemaleRatio: gTop.maleFemaleRatio,
            maleFemaleRatioText: gTop.maleFemaleRatioText,
            byMalignancyGender,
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
            ['Nhóm bệnh Ác tính xác định (Ung thư)', summary.malignantCount, `${summary.malignantPct}%`],
            ['Nhóm Nghi ác – chưa GPB (D37–D48 — phân loại tạm, chưa có GPB)', summary.suspectedCount || 0, `${summary.suspectedPct || 0}%`],
            ['Tỷ trọng ác tính nếu tính cả nghi ác', summary.malignantInclSuspectedCount || 0, `${summary.malignantInclSuspectedPct || 0}%`],
            ['Nhóm bệnh Lành tính', summary.benignCount, `${summary.benignPct}%`],
            ['Chưa phân loại / Khác', summary.otherCount, `${summary.otherPct}%`],
            ['Độ phủ phân loại ICD-10', `${summary.classifiedPct}%`],
            ['Ca đóng/mở HMNT có tiền sử ung thư ĐTT (Z43 / K91.4)', summary.stomaCancerHistoryCount],
            ['Tỷ lệ phẫu thuật xâm lấn tối thiểu (MIS)', summary.misCount, `${summary.misPct}%`],
            ['Tuổi trung vị / Trung bình', `${summary.medianAge ?? '—'} / ${summary.meanAge ?? '—'}`],
            ['Nam (tỷ lệ trên ca đã có giới tính n_valid)', summary.maleCount || 0, (summary.genderFilledCount || 0) > 0 ? `${summary.malePct}%` : '—'],
            ['Nữ (tỷ lệ trên ca đã có giới tính n_valid)', summary.femaleCount || 0, (summary.genderFilledCount || 0) > 0 ? `${summary.femalePct}%` : '—'],
            ['Tỷ số Nam : Nữ', summary.maleFemaleRatioText || '—', ''],
            ['Chưa rõ giới tính / Độ phủ dữ liệu giới tính', `${summary.unknownGenderCount || 0} ca chưa rõ`, `${summary.genderFilledCount || 0}/${summary.total} (${summary.genderCoveragePct || 0}%)`],
            ['Ghi chú mẫu số giới tính', 'Tỷ lệ % Nam / % Nữ được tính theo chuẩn dịch tễ trên số ca đã có thông tin giới tính (n_valid = Nam + Nữ), không gộp ca chưa rõ vào mẫu số %.', ''],
            ['Phương pháp phân loại', 'Mô hình bệnh tật được xây dựng từ chẩn đoán trước mổ trên Lịch mổ tuần, phân nhóm theo ICD-10 (QĐ 4469/QĐ-BYT) bằng quy tắc tự động; chưa đối chiếu kết quả giải phẫu bệnh và mã ICD ra viện trên HIS. Nhóm \'Nghi ác – chưa GPB\' là phân loại tạm.']
        ];
        const ws1 = XLSX.utils.aoa_to_sheet(ws1Data);
        ws1['!cols'] = [{ wch: 46 }, { wch: 32 }, { wch: 22 }];
        XLSX.utils.book_append_sheet(wb, ws1, 'TongQuan');

        // Sheet 2: Nhom benh ICD-10 x 6 Truc & Duong mo
        const ws2Rows = [[
            'STT', 'Mã ICD-10', 'Nhóm bệnh lý', 'Phân loại', 'Tổng ca', 'Tỷ trọng (%)',
            'Nội soi', 'Robot', 'Mổ mở', 'TSM/NSTH', 'Tỷ lệ MIS (%)', 'Tuổi TB',
            'Nam', 'Nữ', 'Chưa rõ GT', '% Nam (n_valid)', 'Tỷ số Nam:Nữ',
            'Trục 1: ĐT', 'Trục 2: TT', 'Trục 3: HM', 'Trục 4: HMNT', 'Trục 5: TV', 'Trục 6: TH trên'
        ]];
        (summary.byIcdGroup || []).forEach((g, idx) => {
            const malLbl = g.malignancy === 'malignant' ? 'Ác tính xác định' : (g.malignancy === 'benign' ? 'Lành tính' : (g.malignancy === 'suspected' ? 'Nghi ác – chưa GPB' : 'Khác'));
            const hasG = (g.genderValidCount || 0) > 0;
            ws2Rows.push([
                idx + 1, g.icdCode, g.label, malLbl, g.count, g.pct,
                g.noisoi, g.robot, g.mo, g.nsth, g.misPct, g.meanAge ?? '',
                g.male || 0, g.female || 0, g.unknown || 0, hasG ? g.malePct : '', g.maleFemaleRatioText || '—',
                g.axes.colon || 0, g.axes.rectal || 0, g.axes.proctology || 0,
                g.axes.stoma || 0, g.axes.hernia_wall || 0, g.axes.upper_gi_combined || 0
            ]);
        });
        const ws2 = XLSX.utils.aoa_to_sheet(ws2Rows);
        ws2['!cols'] = [
            { wch: 5 }, { wch: 16 }, { wch: 40 }, { wch: 16 }, { wch: 9 }, { wch: 12 },
            { wch: 9 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 9 },
            { wch: 7 }, { wch: 7 }, { wch: 11 }, { wch: 15 }, { wch: 13 },
            { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 11 }, { wch: 10 }, { wch: 12 }
        ];
        XLSX.utils.book_append_sheet(wb, ws2, 'NhomBenh_ICD10');

        // Sheet 3: Top Mat Benh
        const ws3Rows = [[
            'STT', 'Mặt bệnh chuẩn hóa', 'Mã ICD-10', 'Tính chất', 'Số ca', 'Tỷ trọng (%)',
            'Nội soi', 'Robot', 'Mổ mở', 'Tỷ lệ MIS (%)', 'Tuổi TB',
            'Nam', 'Nữ', 'Chưa rõ GT', '% Nam (n_valid)', 'Tỷ số Nam:Nữ'
        ]];
        (summary.topConditions || []).forEach((c, idx) => {
            const malLbl = c.malignancy === 'malignant' ? 'Ác tính xác định' : (c.malignancy === 'benign' ? 'Lành tính' : (c.malignancy === 'suspected' ? 'Nghi ác – chưa GPB' : 'Khác'));
            const hasG = (c.genderValidCount || 0) > 0;
            ws3Rows.push([
                idx + 1, c.label, c.icdCode, malLbl, c.count, c.pct,
                c.noisoi, c.robot, c.mo, c.misPct, c.meanAge ?? '',
                c.male || 0, c.female || 0, c.unknown || 0, hasG ? c.malePct : '', c.maleFemaleRatioText || '—'
            ]);
        });
        const ws3 = XLSX.utils.aoa_to_sheet(ws3Rows);
        ws3['!cols'] = [
            { wch: 5 }, { wch: 42 }, { wch: 15 }, { wch: 16 }, { wch: 9 }, { wch: 12 },
            { wch: 9 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 9 },
            { wch: 7 }, { wch: 7 }, { wch: 11 }, { wch: 15 }, { wch: 13 }
        ];
        XLSX.utils.book_append_sheet(wb, ws3, 'TopMatBenh');

        // Sheet 4: Nhom tuoi
        const ws4Rows = [[
            'Nhóm tuổi', 'Tổng ca', 'Tỷ trọng (%)', 'Ác tính (K)', 'Nghi ác – chưa GPB (D37–D48)', 'Lành tính', 'Khác',
            'Tỷ lệ Ác tính trong nhóm (%)', 'Nam', 'Nữ', 'Chưa rõ GT', '% Nam (n_valid)'
        ]];
        (summary.byAgeGroup || []).forEach(a => {
            const hasG = (a.genderValidCount || 0) > 0;
            ws4Rows.push([
                a.label, a.total, a.pct, a.malignant, a.suspected || 0, a.benign, a.other,
                a.malignantPct, a.male || 0, a.female || 0, a.unknown || 0, hasG ? a.malePct : ''
            ]);
        });
        const ws4 = XLSX.utils.aoa_to_sheet(ws4Rows);
        ws4['!cols'] = [
            { wch: 22 }, { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 28 }, { wch: 12 }, { wch: 10 },
            { wch: 24 }, { wch: 7 }, { wch: 7 }, { wch: 11 }, { wch: 15 }
        ];
        XLSX.utils.book_append_sheet(wb, ws4, 'NhomTuoi');

        // Sheet 5: Xu huong thang
        const ws5Rows = [[
            'Tháng', 'Tổng ca', 'Ác tính (K)', 'Nghi ác – chưa GPB (D37–D48)', 'Lành tính', 'Khác',
            'Tỷ lệ Ác tính (%)', 'Nội soi', 'Robot', 'Mổ mở', 'TSM/NSTH', 'Tỷ lệ MIS (%)',
            'Nam', 'Nữ', 'Chưa rõ GT', '% Nam (n_valid)'
        ]];
        (summary.byMonth || []).forEach(m => {
            const hasG = (m.genderValidCount || 0) > 0;
            ws5Rows.push([
                m.monthLabel, m.total, m.malignant, m.suspected || 0, m.benign, m.other,
                m.malignantPct, m.noisoi, m.robot, m.mo, m.nsth, m.misPct,
                m.male || 0, m.female || 0, m.unknown || 0, hasG ? m.malePct : ''
            ]);
        });
        const ws5 = XLSX.utils.aoa_to_sheet(ws5Rows);
        ws5['!cols'] = [
            { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 28 }, { wch: 12 }, { wch: 8 },
            { wch: 16 }, { wch: 9 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 14 },
            { wch: 7 }, { wch: 7 }, { wch: 11 }, { wch: 15 }
        ];
        XLSX.utils.book_append_sheet(wb, ws5, 'XuHuongThang');

        // Sheet 6: GioiTinh_PhanTang
        const ws6Rows = [
            ['PHÂN TẦNG GIỚI TÍNH — MÔ HÌNH BỆNH TẬT PHẪU THUẬT KHOA PTĐTT'],
            ['Khung thời gian', periodLabel || ''],
            ['Ghi chú mẫu số', 'Mẫu số % Nam / % Nữ tính trên n_valid (số ca đã có giới tính).'],
            [],
            ['BẢNG A — CƠ CẤU GIỚI TÍNH × TÍNH CHẤT BỆNH'],
            ['Tính chất bệnh', 'Tổng ca', 'Đã có GT (n_valid)', 'Độ phủ (%)', 'Nam', '% Nam', 'Nữ', '% Nữ', 'Tỷ số Nam:Nữ', 'Chưa rõ']
        ];
        (summary.byMalignancyGender || []).forEach(r => {
            const hasG = (r.genderValidCount || 0) > 0;
            ws6Rows.push([
                r.label, r.total, r.genderValidCount || 0, r.genderCoveragePct || 0,
                r.male || 0, hasG ? r.malePct : '', r.female || 0, hasG ? r.femalePct : '',
                r.maleFemaleRatioText || '—', r.unknown || 0
            ]);
        });
        const hasAllG = (summary.genderFilledCount || 0) > 0;
        ws6Rows.push([
            'Tổng cộng', summary.total || 0, summary.genderFilledCount || 0, summary.genderCoveragePct || 0,
            summary.maleCount || 0, hasAllG ? summary.malePct : '', summary.femaleCount || 0, hasAllG ? summary.femalePct : '',
            summary.maleFemaleRatioText || '—', summary.unknownGenderCount || 0
        ]);
        ws6Rows.push([]);
        ws6Rows.push(['BẢNG B — THÁP TUỔI × GIỚI TÍNH']);
        ws6Rows.push(['Nhóm tuổi', 'Tổng ca', 'Đã có GT (n_valid)', 'Nam', '% Nam', 'Nữ', '% Nữ', 'Tỷ số Nam:Nữ', 'Chưa rõ']);
        (summary.byAgeGroup || []).forEach(a => {
            const hasG = (a.genderValidCount || 0) > 0;
            ws6Rows.push([
                a.label, a.total, a.genderValidCount || 0,
                a.male || 0, hasG ? a.malePct : '', a.female || 0, hasG ? a.femalePct : '',
                a.maleFemaleRatioText || '—', a.unknown || 0
            ]);
        });
        const ws6 = XLSX.utils.aoa_to_sheet(ws6Rows);
        ws6['!cols'] = [
            { wch: 24 }, { wch: 10 }, { wch: 18 }, { wch: 12 }, { wch: 9 },
            { wch: 10 }, { wch: 9 }, { wch: 10 }, { wch: 14 }, { wch: 10 }
        ];
        XLSX.utils.book_append_sheet(wb, ws6, 'GioiTinh_PhanTang');

        const safeStamp = new Date().toISOString().slice(0, 10);
        XLSX.writeFile(wb, `${filenamePrefix}_${safeStamp}.xlsx`);
    }

    const api = {
        TAXONOMY,
        normalizeVi,
        normalizeGender,
        genderLabelFor,
        _genderMetrics,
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
