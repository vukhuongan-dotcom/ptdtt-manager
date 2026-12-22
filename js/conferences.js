// ===== CONFERENCES PAGE — Thống kê báo cáo khoa học Khoa PTĐTT =====

const CONF_REGIONS = {
    international: { label: 'Quốc tế', icon: '🌍' },
    domestic:      { label: 'Trong nước', icon: '🇻🇳' },
    asean:         { label: 'ASEAN', icon: '🌏' }
};

// Chỉ lưu hội nghị mà khoa có báo cáo
const CONF_SEED_DATA = [
    {
        name: "HNKHKT BVĐKKV THỦ ĐỨC 2026",
        nameVi: "Hội nghị Khoa học Kỹ thuật Bệnh viện ĐKKV Thủ Đức năm 2026: Nâng cao năng lực - Phát triển toàn diện - Định hướng chuyên sâu",
        dates: "12/11/2026",
        startDate: "2026-11-12",
        endDate: "2026-11-12",
        location: "TPHCM",
        venue: "Hội trường A, Bệnh viện Đa khoa Khu vực Thủ Đức (Số 64 Lê Văn Chí, P. Linh Xuân, TP. Hồ Chí Minh)",
        region: "domestic",
        organizer: "Bệnh viện Đa khoa Khu vực Thủ Đức",
        website: "https://www.benhvienkhuvucthuduc.vn",
        note: "TS.BSCKII. Nguyễn Phú Hữu tham gia 2 vai trò: (1) Báo cáo viên Phiên 1: Chuyên đề Ngoại khoa (09:00 - 09:15, HT A); (2) Đồng Chủ tọa đoàn Phiên 1: Chuyên đề Ngoại khoa (08:30 - 10:45, HT A) cùng TS.BS Nguyễn Sĩ Bảo (ĐHQG TP.HCM) và BS.CKII Đỗ Quang Sang (PGĐ BV ĐKKV Thủ Đức).",
        presentations: [
            {
                date: "2026-11-12",
                session: "Phiên 1 (Hội trường A): Chuyên đề Ngoại khoa",
                time: "09:00 - 09:15",
                title: "Kết quả Bệnh viện Bình Dân 10 năm đầu tiên triển khai phẫu thuật Robot tại Việt Nam",
                presenter: "TS. BSCKII Nguyễn Phú Hữu",
                language: "vi",
                note: "Trưởng khoa Phẫu thuật Đại trực tràng BV Bình Dân, Phó Chủ tịch Chi hội Phẫu thuật Robot Việt Nam. Đồng thời là Đồng Chủ tọa đoàn Phiên 1 (Chuyên đề Ngoại khoa, 08:30 - 10:45)."
            }
        ]
    },
    {
        name: "HNKHKT MỞ RỘNG BVĐK TP. CẦN THƠ 2026",
        nameVi: "Hội nghị Khoa học Kỹ thuật Mở rộng năm 2026: Hội nhập và phát triển trong kỷ nguyên số",
        dates: "22/10/2026",
        startDate: "2026-10-22",
        endDate: "2026-10-22",
        location: "Cần Thơ",
        venue: "Hội trường Trấn Giang A, Bệnh viện Đa khoa TP. Cần Thơ (Số 04 Châu Văn Liêm, P. An Lạc, Q. Ninh Kiều, TP. Cần Thơ)",
        region: "domestic",
        organizer: "Bệnh viện Đa khoa Thành phố Cần Thơ",
        website: "https://bvcantho.vn",
        note: "TS.BSCKII. Nguyễn Phú Hữu tham gia 2 vai trò: (1) Báo cáo viên Phiên Toàn thể (14:00 - 14:15); (2) Đồng Chủ tọa đoàn Phiên Ngoại khoa (15:00 - 17:30).",
        presentations: [
            {
                date: "2026-10-22",
                session: "Phiên Toàn thể (Hội trường Trấn Giang A)",
                time: "14:00 - 14:15",
                title: "Phẫu thuật robot điều trị ung thư đại trực tràng kinh nghiệm 10 năm",
                presenter: "TS. BSCKII Nguyễn Phú Hữu",
                language: "vi",
                note: "Trưởng khoa Phẫu thuật Đại trực tràng BV Bình Dân, Phó Chủ tịch Chi hội Phẫu thuật Robot Việt Nam. Đồng thời là Đồng Chủ tọa đoàn Phiên Ngoại khoa (15:00 - 17:30)"
            }
        ]
    },
    {
        name: "HỘI NGHỊ NGOẠI TIÊU HÓA BV NHÂN DÂN 115 (2026)",
        nameVi: "Hội nghị Ngoại tiêu hóa Bệnh viện Nhân dân 115: Từ PTNS đến PT bằng Robot Hiện tại và Tương lai",
        dates: "09/09/2026",
        startDate: "2026-09-09",
        endDate: "2026-09-09",
        location: "TPHCM",
        venue: "Hội trường Đổi mới, Tầng 4 – Khu CĐ&ĐT Kỹ thuật cao, BV Nhân Dân 115",
        region: "domestic",
        organizer: "Bệnh viện Nhân Dân 115",
        website: "",
        note: "Chủ tọa: ThS.BS.CKII Cao Hoài Tuấn Anh (PGĐ BV 115), GS. Sherry M. Wren (ĐH Stanford)",
        presentations: [
            {
                date: "2026-09-09",
                session: "Chương trình Chiều: Phẫu thuật Robot",
                time: "14:00 - 14:30",
                title: "Phẫu thuật Robot trong điều trị ung thư trực tràng: Những kinh nghiệm ban đầu tại Bệnh viện Bình Dân",
                presenter: "TS. BSCKII Nguyễn Phú Hữu",
                language: "vi",
                note: "Hội trường Đổi mới, BV Nhân Dân 115"
            }
        ]
    },
    {
        name: "ELSA 2026",
        nameVi: "Hội nghị Quốc tế Thường niên lần thứ 34 Hội Phẫu thuật Nội soi Châu Á (34th Annual Congress of ELSA)",
        dates: "17–19/09/2026",
        startDate: "2026-09-17",
        endDate: "2026-09-19",
        location: "Huế, Việt Nam",
        venue: "Trung tâm Hội nghị TP. Huế (Silk Path Grand Huế)",
        region: "international",
        organizer: "Endoscopic and Laparoscopic Surgeons of Asia (ELSA) & VASEL",
        website: "https://www.elsa-congress.com/",
        note: "Chương trình Báo cáo Khoa học Quốc tế (Main Congress & Video Presentation Schedule)",
        presentations: [
            {
                date: "2026-09-18",
                session: "Video Session 1: Colorectal, Hernia, Thoracic & Others (ID 018)",
                time: "15:40–15:44",
                title: "ROBOTIC LOW ANTERIOR RESECTION WITH SIDE-TO-END ANASTOMOSIS FOR RECTAL CANCER: A STEP-BY-STEP VIDEO DEMONSTRATION",
                presenter: "TS. BSCKII Nguyễn Phú Hữu",
                language: "en",
                note: "Video Presentation Room (Abstract ID: 018)"
            }
        ]
    },
    {
        name: "VASEL 2026",
        nameVi: "Hội nghị Ngoại khoa và Phẫu thuật Nội soi Việt Nam 2026",
        dates: "17/09/2026",
        startDate: "2026-09-17",
        endDate: "2026-09-17",
        location: "Huế, Thừa Thiên Huế",
        venue: "Hội trường Trung ương Huế",
        region: "domestic",
        organizer: "Hội Ngoại khoa & Phẫu thuật Nội soi Việt Nam (VASEL) & Bệnh viện Trung ương Huế",
        website: "https://vasel.vn",
        note: "Bản duyệt thông qua nội dung báo cáo khoa học TQ1B (Khoa Phẫu thuật Đại trực tràng) — 2 bài báo cáo chính thức",
        presentations: [
            {
                date: "2026-09-17",
                session: "Phiên A1: Đại Trực Tràng 1 (A1.11)",
                time: "11:40 - 11:50",
                title: "Đánh giá kết quả sớm của kỹ thuật làm miệng nối cải tiến trong phẫu thuật nội soi điều trị ung thư trực tràng",
                presenter: "BSCKII Vũ Ngọc Anh Tuấn",
                language: "vi",
                note: "Hội trường Trung ương Huế"
            },
            {
                date: "2026-09-17",
                session: "Phiên A3: Robot (A3.5)",
                time: "16:10 - 16:20",
                title: "Kết quả dài hạn phẫu thuật cắt trước thấp bằng robot trong điều trị ung thư trực tràng tại Bệnh viện Bình Dân",
                presenter: "TS.BSCKII Nguyễn Phú Hữu",
                language: "vi",
                note: "Hội trường Trung ương Huế"
            }
        ]
    },
    {
        name: "VSCS 2026 & UCSC 2026",
        nameVi: "Hội nghị Phẫu thuật Đại trực tràng Việt Nam: Phẫu thuật Đại trực tràng trong kỉ nguyên hiện đại",
        dates: "05–06/06/2026",
        startDate: "2026-06-05",
        endDate: "2026-06-06",
        location: "Nha Trang, Khánh Hoà",
        venue: "Khách sạn InterContinental Nha Trang",
        region: "domestic",
        organizer: "Chi hội PT Đại trực tràng Việt Nam & BV Đại học Y Dược TP.HCM",
        website: "https://vscs.com.vn/en",
        note: "",
        presentations: [
            {
                date: "2026-06-05",
                session: "Báo cáo khoa học: Đại trực tràng 1",
                time: "13:00–13:10",
                title: "Ung thư chính giữa đại tràng ngang: Đâu là cách tiếp cận tối ưu?",
                presenter: "BS CKII Phạm Thị Tuyết Minh",
                language: "vi",
                note: ""
            },
            {
                date: "2026-06-05",
                session: "Scientific Session: Colorectal Surgery 2",
                time: "13:00–13:10",
                title: "Low Gastrointestinal Bleeding Due To Meckel's Diverticulum In Adult Patients: A Case Report",
                presenter: "BS Nguyễn Tấn Định",
                language: "en",
                note: ""
            },
            {
                date: "2026-06-05",
                session: "Scientific Session: Colorectal Surgery 2",
                time: "13:10–13:20",
                title: "Surgical Outcomes of Sigmoid Colon–Bladder Fistula Management at Binh Dan Hospital",
                presenter: "BS Phạm Vĩnh Phú",
                language: "en",
                note: ""
            },
            {
                date: "2026-06-05",
                session: "Scientific Session: Colorectal Surgery 2",
                time: "13:20–13:30",
                title: "Early Outcomes of Robot-Assisted Laparoscopic Surgery for Rectal Cancer With or Without Neoadjuvant Therapy",
                presenter: "BS CKII Vũ Khương An",
                language: "en",
                note: ""
            },
            {
                date: "2026-06-05",
                session: "Báo cáo khoa học: Đại trực tràng 3",
                time: "14:45–14:55",
                title: "Kết quả sớm ứng dụng kỹ thuật nối đại trực tràng hai stapler cải tiến trong phẫu thuật nội soi cắt trước",
                presenter: "BS CKII Vũ Ngọc Anh Tuấn",
                language: "vi",
                note: ""
            },
            {
                date: "2026-06-05",
                session: "Colorectal Surgery Video Session",
                time: "15:25–15:35",
                title: "Robot-assisted Low Anterior Resection for Rectal Cancer with side-to-end anastomosis",
                presenter: "BS CKII Nguyễn Phú Hữu",
                language: "en",
                note: "Đồng thời là Chủ tọa phiên Video Session"
            },
            {
                date: "2026-06-05",
                session: "Hội thảo: Nâng cao chăm sóc người bệnh PT Đại trực tràng có lỗ mở ra da",
                time: "16:10–16:40",
                title: "Kết quả chăm sóc viêm da quanh hậu môn nhân tạo mức độ trung bình tại Khoa PTĐTT Bệnh viện Bình Dân",
                presenter: "ThS. ĐD. Nguyễn Thị Ngọc Thùy",
                language: "vi",
                note: ""
            },
            {
                date: "2026-06-06",
                session: "Phiên 1: Điều trị Phẫu thuật Ung thư Đại trực tràng",
                time: "09:00–09:15",
                title: "Kết quả dài hạn của phẫu thuật đại tràng trực tràng bằng robot so với phẫu thuật nội soi thông thường: Kinh nghiệm tại Việt Nam",
                presenter: "BS CKII Nguyễn Phú Hữu",
                language: "vi",
                note: ""
            }
        ]
    }
];

const ConferencesPage = {
    _filterYear: 'all',   // 'all' | '2026' | '2027' | ...
    _expandedConfs: {},

    _getDefaultExpandedConfId(items) {
        if (!items || !items.length) return null;
        const nowItem = items.find(c => this._getStatus(c) === 'now');
        if (nowItem) return nowItem.id;
        const upcoming = items
            .filter(c => {
                const st = this._getStatus(c);
                return st === 'soon' || st === 'upcoming';
            })
            .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
        if (upcoming.length) return upcoming[0].id;
        return items[0].id;
    },

    toggleConfPapersMobile(confId) {
        const all = Store.getAll('conferences')
            .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
        const items = this._filterYear === 'all' ? all
            : all.filter(c => new Date(c.startDate).getFullYear() === parseInt(this._filterYear));
        const defaultId = this._getDefaultExpandedConfId(items);
        const current = this._expandedConfs[confId] !== undefined
            ? !!this._expandedConfs[confId]
            : (confId === defaultId);
        this._expandedConfs[confId] = !current;
        App.renderCurrentPage();
    },

    _canEdit() {
        const s = Auth.getSession();
        if (!s) return false;
        return s.isAdmin === true;
    },

    // Mọi user đăng nhập đều xuất được ảnh
    _canExport() {
        return !!Auth.getSession();
    },

    _ensureSeedData() {
        const items = Store.getAll('conferences');
        // Only seed if completely empty
        if (items && items.length > 0) return;
        CONF_SEED_DATA.forEach(d => Store.add('conferences', d));
        console.log('[Conferences] Seeded', CONF_SEED_DATA.length, 'conferences');
    },

    _getStatus(item) {
        const now = new Date(); now.setHours(0,0,0,0);
        const start = new Date(item.startDate);
        const end   = new Date(item.endDate); end.setHours(23,59,59,999);
        if (now > end)               return 'past';
        if (now >= start && now <= end) return 'now';
        const diff = Math.ceil((start - now) / 86400000);
        return diff <= 30 ? 'soon' : 'upcoming';
    },

    _countdown(item) {
        const now = new Date(); now.setHours(0,0,0,0);
        const start = new Date(item.startDate);
        const end   = new Date(item.endDate);
        const status = this._getStatus(item);
        if (status === 'past') {
            return { text: `Đã diễn ra`, cls: 'conf-cd-past' };
        }
        if (status === 'now') return { text: '🔴 Đang diễn ra', cls: 'conf-cd-now' };
        const diff = Math.ceil((start - now) / 86400000);
        if (diff <= 30) return { text: `⏰ Còn ${diff} ngày`, cls: 'conf-cd-soon' };
        return { text: `Còn ${diff} ngày`, cls: 'conf-cd-upcoming' };
    },

    // ── Ban chủ nhiệm khoa — thứ tự ưu tiên ──
    _LEADERSHIP_ORDER: [
        { match: 'Nguyễn Phú Hữu',        rank: 0, badge: 'Trưởng khoa' },
        { match: 'Vũ Khương An',           rank: 1, badge: 'Phó trưởng khoa' },
        { match: 'Nguyễn Thị Ngọc Thùy',  rank: 2, badge: 'Điều dưỡng trưởng' }
    ],

    _ico(name, size = 15) {
        return (typeof PTDTTIcons !== 'undefined' ? PTDTTIcons.svg(name, size) : '');
    },

    // ── Unique presenters, sorted: leadership first ──
    _uniquePresenters(presentations) {
        return [...new Set(presentations.map(p => p.presenter))];
    },

    _sortedPresenters(presentations) {
        const unique = this._uniquePresenters(presentations);
        const order = this._LEADERSHIP_ORDER;
        return unique.sort((a, b) => {
            const ra = order.find(l => a.includes(l.match));
            const rb = order.find(l => b.includes(l.match));
            if (ra && rb) return ra.rank - rb.rank;
            if (ra) return -1;
            if (rb) return 1;
            return a.localeCompare(b, 'vi');
        });
    },

    // ── Modal: danh sách báo cáo viên thông minh ──
    openPresenterModal(confId) {
        const item = Store.getById('conferences', confId);
        if (!item) return;
        const pres = item.presentations || [];
        const sorted = this._sortedPresenters(pres);
        const order = this._LEADERSHIP_ORDER;

        // For each presenter: count presentations, collect sessions
        const presMap = {};
        pres.forEach(p => {
            if (!presMap[p.presenter]) presMap[p.presenter] = { count: 0, sessions: [], langs: { en: 0, vi: 0 } };
            presMap[p.presenter].count++;
            presMap[p.presenter].sessions.push({ time: p.time, session: p.session, date: p.date, lang: p.language });
            presMap[p.presenter].langs[p.language]++;
        });

        const fmtDate = d => {
            if (!d) return '';
            const dt = new Date(d);
            return `${dt.getDate().toString().padStart(2,'0')}/${(dt.getMonth()+1).toString().padStart(2,'0')}`;
        };

        const rows = sorted.map(name => {
            const info    = presMap[name];
            const leader  = order.find(l => name.includes(l.match));
            const sessions = info.sessions
                .sort((a,b) => (a.date||'').localeCompare(b.date||'') || (a.time||'').localeCompare(b.time||''))
                .map(s => `<div class="cp-pm-session">
                    <span class="cp-pres-time">${fmtDate(s.date)} ${s.time}</span>
                    <span class="cp-pres-lang ${s.lang==='en'?'cp-lang-en':'cp-lang-vi'}">${s.lang.toUpperCase()}</span>
                </div>`).join('');

            return `<div class="cp-pm-row ${leader ? 'cp-pm-leader' : ''}">
                <div class="cp-pm-avatar">${this._presenterInitial(name)}</div>
                <div class="cp-pm-info">
                    <div class="cp-pm-name">${name}</div>
                    <div class="cp-pm-stats">
                        <span>${info.count} bài báo cáo</span>
                        ${info.langs.en > 0 ? `<span class="cp-lang-en cp-lang-count">${info.langs.en} EN</span>` : ''}
                        ${info.langs.vi > 0 ? `<span class="cp-lang-vi cp-lang-count">${info.langs.vi} VI</span>` : ''}
                    </div>
                    <div class="cp-pm-sessions">${sessions}</div>
                </div>
            </div>`;
        }).join('');

        Modal.open(`🎤 Báo cáo viên — ${item.name}`, `
            <div class="cp-pm-subtitle">
                ${sorted.length} báo cáo viên · ${pres.length} bài báo cáo
            </div>
            <div class="cp-pm-list">${rows}</div>
        `);
    },

    _presenterInitial(name) {
        // Lấy chữ cái cuối của họ tên (thường là tên)
        const parts = name.replace(/^(BS|CKII|CKI|CNĐD|ThS|TS|GS|PGS)\s*/gi,'').trim().split(/\s+/);
        return (parts[parts.length - 1] || name)[0].toUpperCase();
    },

    render() {
        this._ensureSeedData();
        const canEdit   = this._canEdit();
        const canExport = this._canExport();

        // Show all conferences (newly added conferences start with 0 presentations)
        const all = Store.getAll('conferences')
            .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '')); // newest first

        // Year filter
        const years = [...new Set(all.map(c => new Date(c.startDate).getFullYear()))].sort((a,b) => b-a);
        let items = this._filterYear === 'all' ? all
            : all.filter(c => new Date(c.startDate).getFullYear() === parseInt(this._filterYear));

        // Global stats — tính theo thời gian thực
        const pastConf    = all.filter(c => this._getStatus(c) === 'past').length;
        const totalPres   = all.reduce((s, c) => s + (c.presentations?.length || 0), 0);
        const totalPresenterSet = new Set(all.flatMap(c => (c.presentations || []).map(p => p.presenter)));
        const totalPresenterCount = totalPresenterSet.size;
        // Fix #1: 'now' (đang diễn ra) không tính vào 'sắp tới'
        const upcoming    = all.filter(c => { const s = this._getStatus(c); return s === 'soon' || s === 'upcoming'; }).length;

        // Year tab pills
        const yearTabs = [
            { key: 'all', label: 'Tất cả' },
            ...years.map(y => ({ key: String(y), label: String(y) }))
        ].map(t => `<button class="conf-time-tab ${this._filterYear === t.key ? 'active' : ''}"
            onclick="ConferencesPage.setYear('${t.key}')">${t.label}</button>`).join('');

        // Cards
        const defaultExpandedId = this._getDefaultExpandedConfId(items);
        const cardsHtml = items.map(item => {
            const status = this._getStatus(item);
            const cd     = this._countdown(item);
            const rg     = CONF_REGIONS[item.region] || CONF_REGIONS.domestic;
            const pres   = item.presentations || [];
            const presenters = this._sortedPresenters(pres);
            const isMobileExpanded = this._expandedConfs[item.id] !== undefined
                ? !!this._expandedConfs[item.id]
                : (item.id === defaultExpandedId);

            // Group presentations by date for preview
            const byDate = {};
            pres.forEach(p => {
                const k = p.date || '';
                if (!byDate[k]) byDate[k] = [];
                byDate[k].push(p);
            });

            const dateKeys = Object.keys(byDate).sort();
            const presPreview = pres.length > 0 ? dateKeys.map(d => {
                const dt = new Date(d);
                const days = ['CN','T2','T3','T4','T5','T6','T7'];
                const label = `${days[dt.getDay()]} ${dt.getDate().toString().padStart(2,'0')}/${(dt.getMonth()+1).toString().padStart(2,'0')}`;
                const rows = byDate[d].sort((a,b) => (a.time||'').localeCompare(b.time||'')).map(p => {
                    const actualIdx = pres.findIndex(orig => orig === p);
                    return `
                    <div class="cp-pres-row">
                        <span class="cp-pres-time">${p.time || '—'}</span>
                        <span class="cp-pres-lang ${p.language === 'en' ? 'cp-lang-en' : 'cp-lang-vi'}">${(p.language || 'vi').toUpperCase()}</span>
                        <span class="cp-pres-title">${p.title}</span>
                        <span class="cp-pres-who">— ${p.presenter}</span>
                        ${canEdit ? `<div class="cp-pres-actions cp-pres-desktop-actions">
                            <button class="btn-icon-sm" onclick="ConferencesPage.openPresentationForm(${item.id}, ${actualIdx})" title="Sửa bài báo cáo" aria-label="Sửa bài báo cáo ${(p.title || '').replace(/"/g, '&quot;')}">${this._ico('edit', 14)}</button>
                            <button class="btn-icon-sm" onclick="ConferencesPage.deletePresentation(${item.id}, ${actualIdx})" title="Xoá bài báo cáo" aria-label="Xoá bài báo cáo ${(p.title || '').replace(/"/g, '&quot;')}">${this._ico('trash', 14)}</button>
                        </div>
                        <button type="button" class="cp-pres-mobile-more" data-conf-pres-more="${item.id}-${actualIdx}" onclick="ConferencesPage.openMobilePresSheet(${item.id}, ${actualIdx})" aria-label="Thao tác bài báo cáo ${(p.title || '').replace(/"/g, '&quot;')}">⋮</button>` : ''}
                    </div>`;
                }).join('');
                return `<div class="cp-day-block">
                    <div class="cp-day-label">📅 ${label}</div>
                    ${rows}
                </div>`;
            }).join('') : `<div class="cp-pres-empty">Chưa có bài báo cáo nào. ${canEdit ? `<button type="button" class="cp-empty-add-btn" onclick="ConferencesPage.openPresentationForm(${item.id})">+ Thêm bài báo cáo</button>` : ''}</div>`;

            const statusCls = status === 'past' ? 'cp-card-past' : status === 'now' ? 'cp-card-now' : status === 'soon' ? 'cp-card-soon' : '';

            return `
            <div class="cp-card ${statusCls}" data-conf-card="${item.id}">
                <div class="cp-card-head">
                    <div class="cp-card-title-block">
                        <div class="cp-conf-name">${item.name}</div>
                        ${item.nameVi ? `<div class="cp-conf-name-vi">${item.nameVi}</div>` : ''}
                    </div>
                    <div class="cp-card-meta-right">
                        <span class="cp-countdown ${cd.cls}">${cd.text}</span>
                    </div>
                </div>

                <div class="cp-card-info">
                    <span class="cp-info-chip">📅 ${item.dates}</span>
                    <span class="cp-info-chip">📍 ${item.location}</span>
                    <span class="cp-info-chip">${rg.icon} ${rg.label}</span>
                    ${item.venue ? `<span class="cp-info-chip">🏨 ${item.venue}</span>` : ''}
                </div>

                <div class="cp-stat-row">
                    <div class="cp-stat-pill cp-stat-pres">
                        <span class="cp-stat-num" data-mp-num-key="conf:${item.id}:pres">${pres.length}</span>
                        <span class="cp-stat-unit">bài báo cáo</span>
                    </div>
                    <div class="cp-stat-pill cp-stat-person cp-stat-person-btn" onclick="ConferencesPage.openPresenterModal(${item.id})" title="Xem danh sách báo cáo viên" role="button" tabindex="0" aria-label="Xem danh sách báo cáo viên của hội nghị ${(item.name || '').replace(/"/g, '&quot;')}">
                        <span class="cp-stat-num" data-mp-num-key="conf:${item.id}:person">${presenters.length}</span>
                        <span class="cp-stat-unit">báo cáo viên ↗</span>
                    </div>
                    <div class="cp-stat-pill cp-stat-lang">
                        <span class="cp-stat-num" data-mp-num-key="conf:${item.id}:en">${pres.filter(p=>p.language==='en').length}</span>
                        <span class="cp-stat-unit">bài EN</span>
                    </div>
                    <div class="cp-stat-pill cp-stat-lang-vi">
                        <span class="cp-stat-num" data-mp-num-key="conf:${item.id}:vi">${pres.filter(p=>p.language==='vi').length}</span>
                        <span class="cp-stat-unit">bài VI</span>
                    </div>
                </div>

                <button type="button" class="cp-mobile-pres-toggle" data-conf-toggle="${item.id}" aria-expanded="${isMobileExpanded ? 'true' : 'false'}" onclick="ConferencesPage.toggleConfPapersMobile(${item.id})">
                    <span style="display:inline-flex;align-items:center;gap:6px">${this._ico('file-text', 15)} ${pres.length > 0 ? (isMobileExpanded ? `Thu gọn ${pres.length} bài báo cáo` : `Xem ${pres.length} bài báo cáo`) : 'Chưa có bài báo cáo'}</span>
                    <span>${isMobileExpanded ? '▴' : '▾'}</span>
                </button>
                <div class="cp-pres-list ${isMobileExpanded ? 'is-mobile-expanded' : 'is-mobile-collapsed'}">${presPreview}</div>

                <div class="cp-card-footer">
                    <div class="cp-footer-desktop">
                        <div class="cp-footer-left">
                            ${item.website ? `<a href="${item.website}" target="_blank" rel="noopener" class="cp-link">${this._ico('external-link', 13)} ${item.website.replace(/^https?:\/\//,'')}</a>` : ''}
                            ${canExport && pres.length > 0 ? `<button class="btn btn-secondary btn-sm" onclick="ConferencesPage.exportImage(${item.id})" title="Xuất ảnh lịch báo cáo" aria-label="Xuất ảnh lịch báo cáo hội nghị ${(item.name || '').replace(/"/g, '&quot;')}">${this._ico('camera', 14)} Xuất ảnh</button>` : ''}
                        </div>
                        ${canEdit ? `<div class="cp-footer-actions">
                            <button class="btn btn-primary btn-sm" onclick="ConferencesPage.openPresentationForm(${item.id})" aria-label="Thêm bài báo cáo mới cho hội nghị ${(item.name || '').replace(/"/g, '&quot;')}">${this._ico('plus', 14)} Bài báo cáo</button>
                            <button class="btn btn-secondary btn-sm" onclick="ConferencesPage.openForm(${item.id})" aria-label="Sửa thông tin hội nghị ${(item.name || '').replace(/"/g, '&quot;')}">${this._ico('edit', 14)} Sửa</button>
                            <button class="btn btn-danger btn-sm" onclick="ConferencesPage.deleteItem(${item.id})" aria-label="Xoá hội nghị ${(item.name || '').replace(/"/g, '&quot;')}">${this._ico('trash', 14)}</button>
                        </div>` : ''}
                    </div>
                    <div class="cp-footer-mobile">
                        ${canEdit ? `<button type="button" class="btn btn-primary btn-sm cp-mobile-add-pres-btn" onclick="ConferencesPage.openPresentationForm(${item.id})" aria-label="Thêm bài báo cáo mới cho hội nghị ${(item.name || '').replace(/"/g, '&quot;')}">${this._ico('plus', 14)} Bài</button>` : ''}
                        <button type="button" class="cp-card-more-btn" data-conf-more="${item.id}" onclick="ConferencesPage.openMobileConfSheet(${item.id})" aria-label="Tiện ích hội nghị ${(item.name || '').replace(/"/g, '&quot;')}">⋮</button>
                    </div>
                </div>
            </div>`;
        }).join('');

        return `
        <div id="conferences-page" class="conf-page">
        <div class="page-header">
            <div>
                <h1 class="page-title">Báo cáo khoa học</h1>
                <p class="page-subtitle">Thống kê tham gia báo cáo tại hội nghị trong nước & quốc tế</p>
            </div>
            ${canEdit ? `<button class="btn btn-primary conf-desktop-add-btn" onclick="ConferencesPage.openForm()" aria-label="Thêm hội nghị mới">
                ${Utils.plusIcon()} Thêm hội nghị
            </button>` : ''}
            <div class="conf-mobile-hdr-tools">
                ${canEdit ? `<button type="button" class="conf-mobile-add-btn" id="conf-mobile-add-btn" onclick="ConferencesPage.openForm()" aria-label="Thêm hội nghị mới">＋ Hội nghị</button>` : ''}
            </div>
        </div>
        
        <!-- Summary stats -->
        <div class="cp-stats-row">
            <div class="cp-stat-card">
                <span class="cp-stat-big">${pastConf}</span>
                <span class="cp-stat-label">Hội nghị đã tham gia</span>
            </div>
            <div class="cp-stat-card cp-stat-highlight">
                <span class="cp-stat-big">${totalPres}</span>
                <span class="cp-stat-label">Tổng bài báo cáo</span>
            </div>
            <div class="cp-stat-card">
                <span class="cp-stat-big">${totalPresenterCount}</span>
                <span class="cp-stat-label">Báo cáo viên của khoa</span>
            </div>
            <div class="cp-stat-card ${upcoming > 0 ? 'cp-stat-upcoming' : ''}">
                <span class="cp-stat-big">${upcoming}</span>
                <span class="cp-stat-label">Hội nghị sắp tới</span>
            </div>
        </div>

        <!-- Year filter -->
        <div class="conf-time-tabs conf-time-tabs--spaced">${yearTabs}</div>

        <!-- Conference cards -->
        ${items.length > 0
            ? `<div class="cp-cards">${cardsHtml}</div>`
            : `<div class="conf-empty">
                <div class="conf-empty-icon">📋</div>
                <div class="conf-empty-text">Chưa có hội nghị nào trong năm ${this._filterYear}</div>
               </div>`
        }
        </div>`;
    },

    setYear(yr) {
        this._filterYear = yr;
        App.renderCurrentPage();
    },

    computeDateDisplay(startStr, endStr) {
        if (!startStr || !endStr) return '';
        const [sY, sM, sD] = startStr.split('-').map(Number);
        const [eY, eM, eD] = endStr.split('-').map(Number);
        if (!sY || !sM || !sD || !eY || !eM || !eD) return '';

        const pad = n => String(n).padStart(2, '0');
        if (sY === eY) {
            if (sM === eM) {
                if (sD === eD) return `${pad(sD)}/${pad(sM)}/${sY}`;
                return `${pad(sD)}–${pad(eD)}/${pad(sM)}/${sY}`;
            }
            return `${pad(sD)}/${pad(sM)}–${pad(eD)}/${pad(eM)}/${sY}`;
        }
        return `${pad(sD)}/${pad(sM)}/${sY}–${pad(eD)}/${pad(eM)}/${eY}`;
    },

    updateDatePreview() {
        const start = document.querySelector('form input[name="startDate"]')?.value;
        const end = document.querySelector('form input[name="endDate"]')?.value;
        const previewEl = document.getElementById('conf-date-preview');
        if (previewEl) {
            const str = this.computeDateDisplay(start, end);
            previewEl.innerHTML = str ? `📅 Ngày hiển thị (tự tính): <strong>${str}</strong>` : '';
        }
    },

    // ===== CRUD =====
    openForm(id) {
        if (!this._canEdit()) return;
        const item = id ? Store.getById('conferences', id) : null;

        Modal.open(item ? 'Sửa hội nghị' : 'Thêm hội nghị', `
            <form onsubmit="ConferencesPage.save(event, ${id || 0})">
                <div class="form-group">
                    <label class="form-label">Tên hội nghị *</label>
                    <input class="form-input" name="name" required value="${item?.name || ''}">
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Ngày bắt đầu *</label>
                        <input class="form-input" type="date" name="startDate" required value="${item?.startDate || ''}" onchange="ConferencesPage.updateDatePreview()">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Ngày kết thúc *</label>
                        <input class="form-input" type="date" name="endDate" required value="${item?.endDate || ''}" onchange="ConferencesPage.updateDatePreview()">
                    </div>
                </div>
                <div class="form-group" style="margin-top:-6px;margin-bottom:12px">
                    <span class="text-sm text-secondary" id="conf-date-preview">
                        ${item?.startDate && item?.endDate ? `📅 Ngày hiển thị (tự tính): <strong>${this.computeDateDisplay(item.startDate, item.endDate)}</strong>` : ''}
                    </span>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Khu vực *</label>
                        <select class="form-select" name="region" required>
                            ${Object.entries(CONF_REGIONS).map(([k,v]) =>
                                `<option value="${k}" ${item?.region===k?'selected':''}>${v.icon} ${v.label}</option>`).join('')}
                        </select>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Địa điểm (thành phố) *</label>
                        <input class="form-input" name="location" required value="${item?.location || ''}">
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Địa điểm cụ thể (khách sạn / hội trường)</label>
                    <input class="form-input" name="venue" value="${item?.venue || ''}">
                </div>
                <div class="form-group">
                    <label class="form-label">Đơn vị tổ chức</label>
                    <input class="form-input" name="organizer" value="${item?.organizer || ''}">
                </div>
                <div class="form-group">
                    <label class="form-label">Website</label>
                    <input class="form-input" type="url" name="website" value="${item?.website || ''}" placeholder="https://...">
                </div>
                <div class="form-group">
                    <label class="form-label">Ghi chú</label>
                    <textarea class="form-textarea form-textarea--short" name="note">${item?.note || ''}</textarea>
                </div>
                <div class="modal-footer">
                    ${item ? `<button type="button" class="btn btn-danger" onclick="ConferencesPage.deleteItem(${id});Modal.close()">Xoá</button>` : ''}
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">${item ? 'Cập nhật' : 'Thêm'}</button>
                </div>
            </form>
        `);
    },

    save(e, id) {
        if (!this._canEdit()) return;
        e.preventDefault();
        const f = new FormData(e.target);
        const existing = id ? Store.getById('conferences', id) : null;
        
        const startDate = f.get('startDate');
        const endDate = f.get('endDate');
        const dates = this.computeDateDisplay(startDate, endDate);

        const data = {
            name:       f.get('name'),
            nameVi:     '',
            startDate:  startDate,
            endDate:    endDate,
            dates:      dates,
            location:   f.get('location'),
            venue:      f.get('venue') || '',
            region:     f.get('region'),
            organizer:  f.get('organizer') || '',
            website:    f.get('website') || '',
            note:       f.get('note') || '',
            presentations: existing?.presentations || []
        };

        if (id) Store.update('conferences', id, data);
        else     Store.add('conferences', data);

        Modal.close();
        App.renderCurrentPage();
        Toast.success(id ? 'Đã cập nhật hội nghị' : 'Đã thêm hội nghị');
    },

    async deleteItem(id) {
        if (!this._canEdit()) return;
        const item = Store.getById('conferences', id);
        const confirmed = await Confirm.show({
            title: 'Xoá hội nghị',
            message: `Bạn có chắc chắn muốn xoá hội nghị${item?.name ? ` <strong>${item.name}</strong>` : ' này'}?<br>Hành động này không thể hoàn tác.`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xoá hội nghị',
            cancelText: 'Giữ lại'
        });
        if (!confirmed) return;
        Store.remove('conferences', id);
        Modal.close();
        App.renderCurrentPage();
        Toast.success('Đã xoá hội nghị');
    },

    // ===== PRESENTATION MANAGEMENT (BÀI BÁO CÁO) =====
    openPresentationForm(confId, presIndex = null) {
        if (!this._canEdit()) return;
        const item = Store.getById('conferences', confId);
        if (!item) return;

        const pres = (presIndex !== null && item.presentations) ? item.presentations[presIndex] : null;

        const staffList = Store.getAll('staff');
        const doctors = staffList
            .filter(s => s.role?.includes('Bác sĩ') || s.role?.includes('Trưởng khoa') || s.role?.includes('Phó trưởng khoa'))
            .map(s => `${s.title || ''} ${s.name}`.trim());

        Modal.open(pres ? 'Sửa bài báo cáo' : 'Thêm bài báo cáo', `
            <form onsubmit="ConferencesPage.savePresentation(event, ${confId}, ${presIndex !== null ? presIndex : 'null'})">
                <div class="form-group">
                    <label class="form-label">Tên hội nghị</label>
                    <input class="form-input" disabled value="${item.name.replace(/"/g, '&quot;')}">
                </div>
                <div class="form-group">
                    <label class="form-label">Tên bài báo cáo *</label>
                    <input class="form-input" name="title" required value="${(pres?.title || '').replace(/"/g, '&quot;')}" placeholder="VD: Phẫu thuật robot cắt trực tràng...">
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Báo cáo viên *</label>
                        <input class="form-input" name="presenter" id="pres-presenter-input" required value="${(pres?.presenter || '').replace(/"/g, '&quot;')}" placeholder="Chọn hoặc nhập tên bác sĩ..." list="doctors-list">
                        <datalist id="doctors-list">
                            ${doctors.map(d => `<option value="${d.replace(/"/g, '&quot;')}">`).join('')}
                        </datalist>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Ngôn ngữ *</label>
                        <select class="form-select" name="language" required>
                            <option value="vi" ${pres?.language==='vi'?'selected':''}>🇻🇳 Tiếng Việt (VI)</option>
                            <option value="en" ${pres?.language==='en'?'selected':''}>🇬🇧 Tiếng Anh (EN)</option>
                        </select>
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label class="form-label">Ngày báo cáo *</label>
                        <input class="form-input" type="date" name="date" required value="${pres?.date || item?.startDate || ''}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Giờ báo cáo (VD: 08:30 - 09:00)</label>
                        <input class="form-input" name="time" value="${pres?.time || ''}" placeholder="08:30 - 09:00">
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label">Phiên báo cáo (Tuỳ chọn)</label>
                    <input class="form-input" name="session" value="${(pres?.session || '').replace(/"/g, '&quot;')}" placeholder="VD: Phiên Đại trực tràng 1">
                </div>
                <div class="modal-footer">
                    ${presIndex !== null ? `<button type="button" class="btn btn-danger" onclick="ConferencesPage.deletePresentation(${confId}, ${presIndex});Modal.close()">Xoá bài này</button>` : ''}
                    <button type="button" class="btn btn-secondary" onclick="Modal.close()">Huỷ</button>
                    <button type="submit" class="btn btn-primary">${presIndex !== null ? 'Cập nhật' : 'Thêm bài báo cáo'}</button>
                </div>
            </form>
        `);
    },

    savePresentation(e, confId, presIndex = null) {
        if (!this._canEdit()) return;
        e.preventDefault();
        const f = new FormData(e.target);
        const item = Store.getById('conferences', confId);
        if (!item) return;

        const presData = {
            title:     f.get('title'),
            presenter: f.get('presenter'),
            language:  f.get('language') || 'vi',
            date:      f.get('date'),
            time:      f.get('time') || '—',
            session:   f.get('session') || ''
        };

        const presentations = [...(item.presentations || [])];

        if (presIndex !== null && presIndex >= 0) {
            presentations[presIndex] = presData;
        } else {
            presentations.push(presData);
        }

        Store.update('conferences', confId, { presentations });
        Modal.close();
        App.renderCurrentPage();
        Toast.success(presIndex !== null ? 'Đã cập nhật bài báo cáo' : 'Đã thêm bài báo cáo');
    },

    async deletePresentation(confId, presIndex) {
        if (!this._canEdit()) return;
        const item = Store.getById('conferences', confId);
        if (!item || !item.presentations || !item.presentations[presIndex]) return;

        const pres = item.presentations[presIndex];
        const confirmed = await Confirm.show({
            title: 'Xoá bài báo cáo',
            message: `Bạn có chắc muốn xoá bài báo cáo <strong>${pres.title}</strong> của bác sĩ <strong>${pres.presenter}</strong>?`,
            icon: '🗑️',
            type: 'danger',
            confirmText: 'Xoá bài báo cáo',
            cancelText: 'Giữ lại'
        });
        if (!confirmed) return;

        const presentations = [...item.presentations];
        presentations.splice(presIndex, 1);
        Store.update('conferences', confId, { presentations });

        Modal.close();
        App.renderCurrentPage();
        Toast.success('Đã xoá bài báo cáo');
    },

    // ── Xuất ảnh lịch báo cáo ──
    async exportImage(confId) {
        const item = Store.getById('conferences', confId);
        if (!item) return;
        const pres = item.presentations || [];
        if (!pres.length) { Toast.error('Không có bài báo cáo để xuất!'); return; }

        // Group by date
        const byDate = {};
        pres.forEach(p => {
            const k = p.date || '';
            if (!byDate[k]) byDate[k] = [];
            byDate[k].push(p);
        });
        const dateKeys = Object.keys(byDate).sort();

        const fmtDateFull = d => {
            if (!d) return '';
            const dt  = new Date(d);
            const days = ['Chủ nhật','Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy'];
            return `${days[dt.getDay()]}, ${dt.getDate().toString().padStart(2,'0')}/${(dt.getMonth()+1).toString().padStart(2,'0')}/${dt.getFullYear()}`;
        };

        // Build table rows for each day
        const dayBlocks = dateKeys.map(d => {
            const dayPres = byDate[d].sort((a,b) => (a.time||'').localeCompare(b.time||''));
            const rows = dayPres.map((p, i) => {
                const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
                const langBg  = p.language === 'en' ? '#dbeafe' : '#dcfce7';
                const langClr = p.language === 'en' ? '#1d4ed8' : '#15803d';
                return `<tr style="background:${bg};border-bottom:1px solid #e2e8f0">
                    <td style="padding:10px 12px;white-space:nowrap;font-size:13px;font-weight:700;color:var(--primary, #1D2357);width:100px">${p.time || '—'}</td>
                    <td style="padding:10px 12px;width:36px;text-align:center">
                        <span style="background:${langBg};color:${langClr};font-size:10px;font-weight:800;padding:2px 6px;border-radius:5px">${p.language.toUpperCase()}</span>
                    </td>
                    <td style="padding:10px 12px;font-size:13px;color:#0f172a;line-height:1.45">${p.title}</td>
                    <td style="padding:10px 12px;font-size:12px;color:#475569;white-space:nowrap;min-width:160px">${p.presenter}</td>
                    <td style="padding:10px 12px;font-size:11px;color:#94a3b8;font-style:italic">${p.session || ''}</td>
                </tr>`;
            }).join('');
            return `
                <div style="margin-bottom:20px">
                    <div style="background:linear-gradient(90deg,#0f172a,#1e3a5f);padding:9px 16px;border-radius:8px 8px 0 0">
                        <span style="color:#67e8f9;font-size:13px;font-weight:700">📅 ${fmtDateFull(d)}</span>
                        <span style="color:#94a3b8;font-size:12px;margin-left:10px">${dayPres.length} bài báo cáo</span>
                    </div>
                    <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;overflow:hidden">
                        <thead>
                            <tr style="background:#f1f5f9">
                                <th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px">Giờ</th>
                                <th style="padding:8px 12px;text-align:center;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase"></th>
                                <th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px">Tiêu đề báo cáo</th>
                                <th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px">Báo cáo viên</th>
                                <th style="padding:8px 12px;text-align:left;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px">Phiên</th>
                            </tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>`;
        }).join('');

        const sorted = this._sortedPresenters(pres);
        const presenterChips = sorted.map(name => {
            const leader = this._LEADERSHIP_ORDER.find(l => name.includes(l.match));
            return `<span style="display:inline-flex;align-items:center;gap:5px;background:${leader?'#fef3c7':'#f8fafc'};border:1px solid ${leader?'#fde68a':'#e2e8f0'};padding:4px 12px;border-radius:20px;font-size:12px;color:#0f172a;font-weight:600;margin:3px">
                ${leader?'⭐':'🎤'} ${name}${leader?` <span style="font-size:10px;color:#92400e;font-weight:700">${leader.badge}</span>`:''}
            </span>`;
        }).join('');

        const exportDate = new Date().toLocaleDateString('vi-VN');
        const exporter = Auth.getSession()?.name || Auth.getSession()?.username || 'Hệ thống';

        const container = document.createElement('div');
        container.style.cssText = 'position:fixed;left:-9999px;top:0;z-index:-1;';
        container.innerHTML = `
        <div id="conf-export-target" style="width:1100px;padding:0;background:#fff;font-family:'Be Vietnam Pro','Noto Sans',-apple-system,BlinkMacSystemFont,sans-serif;color:#0f172a;">
            <!-- Header -->
            <div style="background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);padding:24px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px">
                <div style="flex:0 0 auto">
                    <div data-export-dept-title style="font-size:20px;font-weight:800;color:#ffffff;letter-spacing:normal;white-space:nowrap;line-height:1.25">KHOA PHẪU THUẬT ĐẠI TRỰC TRÀNG</div>
                    <div style="font-size:13px;color:#cbd5e1;margin-top:2px">Bệnh viện Bình Dân · TP. Hồ Chí Minh</div>
                </div>
                <div style="text-align:right;min-width:0">
                    <div style="font-size:20px;font-weight:800;color:#ffffff;letter-spacing:normal">BÁO CÁO KHOA HỌC</div>
                    <div style="font-size:13px;color:#cbd5e1;margin-top:2px">&nbsp;</div>
                </div>
            </div>

            <!-- Conference info bar: tên hội nghị nổi bật + ngày + địa điểm -->
            <div style="padding:14px 36px;background:#f0f9ff;border-bottom:2px solid #bae6fd">
                <div style="font-size:16px;font-weight:800;color:#0f172a;margin-bottom:6px">${item.name}</div>
                <div style="display:flex;gap:24px;flex-wrap:wrap;align-items:center">
                    <span style="font-size:13px;font-weight:600;color:#334155">📅 ${item.dates}</span>
                    <span style="font-size:13px;color:#334155">📍 ${item.location}${item.venue?' — '+item.venue:''}</span>
                    <span style="margin-left:auto;font-size:13px;font-weight:700;color:var(--primary, #1D2357)">Tổng: ${pres.length} bài báo cáo · ${sorted.length} báo cáo viên</span>
                </div>
            </div>

            <!-- Content -->
            <div style="padding:20px 36px 8px">${dayBlocks}</div>

            <!-- Presenter summary -->
            <div style="padding:12px 36px 20px">
                <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px">Báo cáo viên của khoa</div>
                <div style="display:flex;flex-wrap:wrap;gap:0">${presenterChips}</div>
            </div>

            <!-- Footer -->
            <div style="padding:10px 36px;border-top:2px solid #e2e8f0;display:flex;justify-content:space-between;font-size:11px;color:#94a3b8;background:#f8fafc">
                <span>Khoa Phẫu thuật Đại trực tràng — Bệnh viện Bình Dân · Xuất bởi: ${exporter}</span>
                <span>Xuất lúc ${new Date().toLocaleTimeString('vi-VN')} ngày ${exportDate}</span>
            </div>
        </div>`;
        document.body.appendChild(container);

        const target = container.querySelector('#conf-export-target');
        await Utils.loadScript('html2canvas');
        const EXPORT_SCALE = Math.max(Math.ceil(2560 / 1100), 3); // ≥ 2640px (2K)
        if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
            MotionPrimitives.freezeForExport(true);
        }
        html2canvas(target, {
            scale: EXPORT_SCALE,
            useCORS: true,
            backgroundColor: '#ffffff',
            logging: false,
            letterRendering: true,
            allowTaint: false,
            imageTimeout: 15000,
        }).finally(() => {
            if (typeof MotionPrimitives !== 'undefined' && typeof MotionPrimitives.freezeForExport === 'function') {
                MotionPrimitives.freezeForExport(false);
            }
        }).then(canvasEl => {
            Utils.applyExportWatermark(canvasEl);
            canvasEl.toBlob(blob => {
                const url = URL.createObjectURL(blob);
                const a   = document.createElement('a');
                a.href    = url;
                const confNameSlug = (item.name || 'HoiNghi')
                    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
                    .replace(/đ/gi,'d').replace(/[^a-zA-Z0-9\s]/g,'')
                    .trim().replace(/\s+/g,'_');
                const todaySlug = new Date().toLocaleDateString('vi-VN').replace(/\//g,'');
                a.download = `BaoCaoKhoaHoc_${confNameSlug}_${todaySlug}.png`;
                a.click();
                URL.revokeObjectURL(url);
                document.body.removeChild(container);
                Toast.success('Đã xuất ảnh lịch báo cáo (2K PNG)!');
            }, 'image/png');
        }).catch(err => {
            console.error('Conf export failed:', err);
            Toast.error('Không thể xuất ảnh. Vui lòng thử lại.');
            document.body.removeChild(container);
        });
    },

    // ===== FEAT-241: MOBILE CONFERENCE & PRESENTATION SHEETS =====
    openMobileConfSheet(confId) {
        const item = Store.getById('conferences', confId);
        if (!item) return;
        const canEdit = this._canEdit();
        const canExport = this._canExport();
        const pres = item.presentations || [];
        Modal.open(Utils.escapeHtml(item.name || 'Hội nghị khoa học'), `
            <div class="conf-sheet-meta">
                <div>📅 ${Utils.escapeHtml(item.dates || '—')} · 📍 ${Utils.escapeHtml(item.location || '—')}</div>
                <div class="conf-sheet-subnote">📄 ${pres.length} bài báo cáo</div>
            </div>
            <div class="conf-sheet-actions">
                <button type="button" class="conf-sheet-btn" onclick="Modal.close();ConferencesPage.openPresenterModal(${item.id})">
                    <span>${this._ico('users', 15)} Danh sách báo cáo viên</span><span>Xem</span>
                </button>
                ${item.website ? `
                <a href="${Utils.escapeHtml(item.website)}" target="_blank" rel="noopener" class="conf-sheet-btn">
                    <span>${this._ico('external-link', 15)} Trang web hội nghị</span><span>Mở link</span>
                </a>` : ''}
                ${canExport && pres.length > 0 ? `
                <button type="button" class="conf-sheet-btn" onclick="Modal.close();ConferencesPage.exportImage(${item.id})">
                    <span>${this._ico('camera', 15)} Xuất ảnh lịch báo cáo</span><span>PNG 2K</span>
                </button>` : ''}
                ${canEdit ? `
                <button type="button" class="conf-sheet-btn" onclick="Modal.close();ConferencesPage.openPresentationForm(${item.id})">
                    <span>${this._ico('plus', 15)} Thêm bài báo cáo</span><span>Mới</span>
                </button>
                <button type="button" class="conf-sheet-btn" onclick="Modal.close();ConferencesPage.openForm(${item.id})">
                    <span>${this._ico('edit', 15)} Sửa thông tin hội nghị</span><span>Chỉnh sửa</span>
                </button>
                <button type="button" class="conf-sheet-btn is-danger" onclick="Modal.close();ConferencesPage.deleteItem(${item.id})">
                    <span>${this._ico('trash', 15)} Xoá hội nghị</span><span>Xoá</span>
                </button>` : ''}
            </div>
        `);
    },

    openMobilePresSheet(confId, presIndex) {
        const item = Store.getById('conferences', confId);
        if (!item) return;
        const p = (item.presentations || [])[presIndex];
        if (!p) return;
        const canEdit = this._canEdit();
        Modal.open(Utils.escapeHtml(p.title || 'Bài báo cáo'), `
            <div class="conf-sheet-meta">
                <div>🎤 ${Utils.escapeHtml(p.presenter || '—')}</div>
                <div class="conf-sheet-subnote">${Utils.escapeHtml(p.time || '—')} · ${(p.language || 'vi').toUpperCase()} · ${Utils.escapeHtml(item.name || '')}</div>
            </div>
            <div class="conf-sheet-actions">
                ${canEdit ? `
                <button type="button" class="conf-sheet-btn" onclick="Modal.close();ConferencesPage.openPresentationForm(${confId}, ${presIndex})">
                    <span>${this._ico('edit', 15)} Sửa bài báo cáo</span><span>Chỉnh sửa</span>
                </button>
                <button type="button" class="conf-sheet-btn is-danger" onclick="Modal.close();ConferencesPage.deletePresentation(${confId}, ${presIndex})">
                    <span>${this._ico('trash', 15)} Xoá bài báo cáo</span><span>Xoá</span>
                </button>` : ''}
            </div>
        `);
    }
};

