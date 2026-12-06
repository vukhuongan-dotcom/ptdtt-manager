// AUTO-GENERATED FROM data/disease_taxonomy_2026.json — DO NOT EDIT DIRECTLY.
// Run: python3 scripts/sync_disease_taxonomy.py
(function (root) {
    'use strict';
    const taxonomy = {
    "version": "2026.5",
    "title": "Hệ phân loại Mô hình Bệnh tật 2 tầng Khoa Phẫu thuật Đại trực tràng (ICD-10 x 6 Trục năng lực)",
    "ageGroups": [
        {
            "key": "<40",
            "label": "Dưới 40 tuổi",
            "min": 0,
            "max": 39
        },
        {
            "key": "40-49",
            "label": "40–49 tuổi",
            "min": 40,
            "max": 49
        },
        {
            "key": "50-59",
            "label": "50–59 tuổi",
            "min": 50,
            "max": 59
        },
        {
            "key": "60-69",
            "label": "60–69 tuổi",
            "min": 60,
            "max": 69
        },
        {
            "key": "70-79",
            "label": "70–79 tuổi",
            "min": 70,
            "max": 79
        },
        {
            "key": ">=80",
            "label": "Từ 80 tuổi trở lên",
            "min": 80,
            "max": 150
        }
    ],
    "typoReplacements": [
        [
            "comdyloma",
            "condyloma"
        ],
        [
            "carcimatosis",
            "carcinomatosis"
        ],
        [
            "ap-xe",
            "ap xe"
        ],
        [
            "apxe",
            "ap xe"
        ],
        [
            "polype",
            "polyp"
        ],
        [
            "polip",
            "polyp"
        ],
        [
            "thoat bi",
            "thoat vi"
        ],
        [
            "hartman ",
            "hartmann "
        ]
    ],
    "pastHistorySplitPattern": "\\s*(?:/| - |-|,)\\s*",
    "pastHistoryClausePattern": "\\b(?:da mo|da phau thuat|da pt\\b|da cat|da dieu tri|dang hoa tri|da hoa tri|da xa tri|hau phau)\\b",
    "cancerHistoryPattern": "(?:\\bk\\b|ung thu|\\bu ac\\b|carcinom[a-z]*|sarcom[a-z]*|lymphom[a-z]*|\\bgist\\b[^|]*(?:da mo|da phau thuat|da pt\\b|da cat)|\\bu (?:cua )?(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach|truc trang|ong hau mon|da day|hang vi|hang mon vi|mon vi|than vi|phinh vi|tam vi)[^|]*(?:da mo|da phau thuat|da pt\\b|da cat))",
    "icdGroups": [
        {
            "key": "Z43_Z93",
            "icdCode": "Z43 / K91.4",
            "label": "Đóng, mở & sửa Hậu môn nhân tạo",
            "shortLabel": "Hậu môn nhân tạo (Z43/K91.4)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [],
            "diagPatterns": [
                "^(?:hoi trang ra da|hong trang ra da|hau mon nhan tao|hmnt\\b|sa hmnt|sa hau mon nhan tao|hep hmnt|hep hau mon nhan tao|lo mo thong|stoma\\b|dong hoi trang|dong hong trang|dong hau mon|dong hmnt|dai trang.*ra da)"
            ],
            "methodPatterns": [
                "(?:dong hoi trang|dong hong trang|dong hau mon|dong hmnt|dong dai trang ra da|dong stoma|dong lo mo thong|tai lap luu thong|lap lai luu thong|hartmann reversal|sua hmnt|sua lai hmnt|sua hau mon nhan tao|tao hinh hmnt|tao hinh hau mon nhan tao|phau thuat dong\\b)"
            ],
            "excludeDiagPatterns": [
                "^(?:thoat vi|hep mieng noi|ro mieng noi|xuat huyet|tac ruot|ban tac ruot|nhiem trung|ap xe)"
            ],
            "excludeDmPatterns": [
                "^(?:hoi trang ra da|hong trang ra da|hau mon nhan tao|hmnt\\b)[^|]*(?:/|-|,)\\s*(?:u|k|ung thu|u ac|carcinom[a-z]*)\\s+(?:dai trang|manh trang|sigma|goc gan|goc lach|truc trang|da day|hang vi|ruot non)(?![^|]*(?:da mo|da phau thuat|da pt\\b|da cat))\\b[^|]* \\| (?!.*(?:dong |tai lap|lap lai|reversal|sua hmnt)).*(?:cat (?:dai trang|manh trang|truc trang|truoc|cuc thap|doan|ban phan|toan bo)|miles|hartmann)"
            ]
        },
        {
            "key": "C19_C21",
            "icdCode": "C19–C21",
            "label": "Ung thư trực tràng, nối sigma–TT & ống hậu môn",
            "shortLabel": "K Trực tràng & Ống HM (C19–C21)",
            "malignancy": "malignant",
            "target": "active_dm",
            "patterns": [
                "(?:(?:(?<!nghi )(?<!theo doi )(?<!td )\\b(?:k|ung thu|u ac|adenocarcinoma|net|u than kinh noi tiet|krukenberg)\\b|(?<!nghi )(?<!theo doi )(?<!td )\\bcarcinom(?!atosis)[a-z]*\\b).*(?:truc trang|ong hau mon|noi dai truc trang|dt-tt|sigma.?truc trang)|(?:truc trang|ong hau mon).*(?:(?<!nghi )(?<!theo doi )(?<!td )\\b(?:k|ung thu|u ac|adenocarcinoma|net|u than kinh noi tiet|krukenberg)\\b|(?<!nghi )(?<!theo doi )(?<!td )\\bcarcinom(?!atosis)[a-z]*\\b))[^|]* \\| ",
                "(?:truc trang|ong hau mon|sigma.?truc trang)[^|]*(?<!nghi )hoa ac[^|]* \\| ",
                "(?<!nghi )hoa ac[^|]*(?:truc trang|ong hau mon|sigma.?truc trang)[^|]* \\| ",
                "^(?!.*(?:nghi|theo doi|\\btd\\b)\\s+(?:tu\\s+|do\\s+|u\\s+)?gist).*(?:\\bu (?:cua |lon |to |nho |duoi niem |sui |loet )*(?:truc trang|ong hau mon|noi dai truc trang|dt-tt|sigma.?truc trang)|(?:polyp|da polyp)[^|]*(?:truc trang|ong hau mon)[^|]*(?:nghi ac|nghi hoa ac))[^|]* \\| .*(?<!\\+/- )(?<!\\+- )(?:cat truoc|cat cuc thap|\\blar\\b|\\btme\\b|tatme|\\bmiles\\b|\\bapr\\b|cat cut|cat (?:doan )?truc trang|gian co that|\\bisr\\b|pull[- ]?through|hartmann(?!\\s*reversal))"
            ],
            "excludeDiagPatterns": [
                "^(?:thoat vi|hep mieng noi|ban hep mieng noi|ro mieng noi|hep mon vi sau|ro hau mon|ro truc trang.*tia xa|tut hong trang|xuat huyet mieng noi|ap xe vet mo|nhiem trung vet mo).*(?:da mo|da phau thuat|da cat|da xa tri|sau dong)"
            ]
        },
        {
            "key": "C18",
            "icdCode": "C18",
            "label": "Ung thư đại tràng các đoạn",
            "shortLabel": "K Đại tràng (C18)",
            "malignancy": "malignant",
            "target": "active_dm",
            "patterns": [
                "(?:(?:(?<!nghi )(?<!theo doi )(?<!td )\\b(?:k|ung thu|u ac|adenocarcinoma|net|u than kinh noi tiet|krukenberg)\\b|(?<!nghi )(?<!theo doi )(?<!td )\\bcarcinom(?!atosis)[a-z]*\\b).*(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach)|(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach).*(?:(?<!nghi )(?<!theo doi )(?<!td )\\b(?:k|ung thu|u ac|adenocarcinoma|net|u than kinh noi tiet|krukenberg)\\b|(?<!nghi )(?<!theo doi )(?<!td )\\bcarcinom(?!atosis)[a-z]*\\b))[^|]* \\| ",
                "(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach)[^|]*(?<!nghi )hoa ac[^|]* \\| ",
                "(?<!nghi )hoa ac[^|]*(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach)[^|]* \\| ",
                "^(?!.*(?:nghi|theo doi|\\btd\\b)\\s+(?:tu\\s+|do\\s+|u\\s+)?gist)(?!.*\\b(?:u mo|lipoma|u nang|u mac treo|u dang polyp)\\b).*(?:\\bu (?:cua |lon |to |nho |duoi niem |sui |loet )*(?:dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach)|(?:polyp|da polyp)[^|]*(?:dai trang|manh trang|sigma|goc gan|goc lach)[^|]*(?:nghi ac|nghi hoa ac))[^|]* \\| .*(?<!\\+/- )(?<!\\+- )(?:cat (?:toan bo |gan toan bo |nua |doan )?(?:dai trang|manh trang)|noi cat dai trang|colectomy|hemicolectomy|\\bcme\\b|cat truoc|hartmann(?!\\s*reversal))"
            ],
            "excludeDiagPatterns": [
                "^(?:thoat vi|hep mieng noi|ban hep mieng noi|ro mieng noi|hep mon vi sau|ro hau mon|ro truc trang.*tia xa|tut hong trang|xuat huyet mieng noi|ap xe vet mo|nhiem trung vet mo).*(?:da mo|da phau thuat|da cat|da xa tri|sau dong)"
            ]
        },
        {
            "key": "C15_C26_OTHER",
            "icdCode": "C15–C26, C45–C49, C78, C81–C85",
            "label": "Ung thư dạ dày, thực quản, GIST & ác tính ổ bụng khác",
            "shortLabel": "K Dạ dày, GIST & Ác tính khác",
            "malignancy": "malignant",
            "target": "active_dm",
            "patterns": [
                "(?:(?<!nghi )(?<!theo doi )(?<!td )\\b(?:k|ung thu|u ac|adenocarcinoma|net|u than kinh noi tiet|krukenberg)\\b|(?<!nghi )(?<!theo doi )(?<!td )\\bcarcinom(?!atosis)[a-z]*\\b)[^|]* \\| ",
                "^(?!.*(?:nghi|theo doi|\\btd\\b)\\s+(?:tu\\s+|do\\s+|u\\s+)?gist)(?!.*(?:nghi|theo doi|\\btd\\b)\\s+(?:tu\\s+|do\\s+|u\\s+)?(?:carcinomatosis|lymphom[a-z]*|sarcom[a-z]*)).*(?:(?<!nghi )(?<!theo doi )(?<!td )\\b(?:carcinomatosis|sarcom[a-z]*|gist|u mo dem|lymphom[a-z]*)\\b)[^|]* \\| ",
                "^(?!.*(?:nghi|theo doi|\\btd\\b)\\s+(?:tu\\s+|do\\s+|u\\s+)?gist)(?!.*\\b(?:u mo|lipoma|u nang|u mac treo|peuzt|peutz)\\b).*(?:\\bu (?:cua |lon |to |nho |sui |loet )*(?:da day|hang vi|hang mon vi|mon vi|than vi|phinh vi|tam vi|bo cong|ruot non|ta trang|hoi trang|hong trang|tuy|ta tuy|thuc quan|gan|duong mat))[^|]* \\| .*(?<!\\+/- )(?<!\\+- )(?:cat (?:ban phan|toan bo|gan toan bo)[^|]*da day|cat da day[^|]*nao hach|cat doan (?:ruot non|ta trang|hoi trang|hong trang)|cat ruot non|cat khoi ta tuy|whipple)"
            ],
            "excludeDiagPatterns": [
                "^(?!.*(?:\\b(?:k|ung thu|u ac|carcinom[a-z]*|u)\\s+(?:cua\\s+)?(?:da day|thuc quan|ta trang|ruot non|hoi trang|hong trang|hang vi|hang mon vi|mon vi|than vi|phinh vi|tam vi|gan|duong mat|tui mat|tuy)|gist|u mo dem|sarcom[a-z]*|carcinomatosis|sau phuc mac|lymphom[a-z]*|krukenberg)).*\\b(?:k|ung thu|u ac|carcinom[a-z]*|u)\\s+(?:phoi|bang quang|co tu cung|tu cung|noi mac tu cung|buong trung|vu|tuyen giap|tien liet|tuyen tien liet|than|am dao|thanh quan|vom|nao)\\b",
                "^(?:thoat vi|hep mieng noi|ban hep mieng noi|ro mieng noi|hep mon vi sau|ro hau mon|ro truc trang.*tia xa|tut hong trang|xuat huyet mieng noi|ap xe vet mo|nhiem trung vet mo).*(?:da mo|da phau thuat|da cat|da xa tri|sau dong)"
            ]
        },
        {
            "key": "C50_C80_NON_GI_INVASIVE",
            "icdCode": "C53, C56, C67…",
            "label": "Ung thư ngoài tiêu hóa xâm lấn / mổ phối hợp",
            "shortLabel": "K Ngoài TH xâm lấn (C53–C67…)",
            "malignancy": "malignant",
            "target": "active_dm",
            "patterns": [
                "(?:(?=.*(?:xam lan|tai phat|di can))(?=.*\\b(?:(?<!nghi )(?<!theo doi )(?<!td )k|ung thu|u ac|carcinom[a-z]*)\\s+(?:phoi|bang quang|co tu cung|tu cung|noi mac tu cung|buong trung|vu|tuyen giap|tien liet|tuyen tien liet|than|am dao)\\b))[^|]* \\| "
            ],
            "excludeDiagPatterns": [
                "(?:da mo|xa tri|^(?:thoat vi|hoi trang ra da|hong trang ra da|hau mon nhan tao|hmnt\\b|ro truc trang.*tia xa))"
            ]
        },
        {
            "key": "D37_D48",
            "icdCode": "D37–D48",
            "label": "Nghi ác – chưa GPB (phân loại tạm, chưa có GPB)",
            "shortLabel": "Nghi ác – chưa GPB (D37–D48)",
            "malignancy": "suspected",
            "target": "active_dm",
            "patterns": [
                "(?:u duoi niem|\\bu lst\\b|lst-?ng|lst-?g|u nhay ruot thua|mucocele|chua ro ban chat|nghi hoa ac|nghi ac tinh|\\bnghi ac\\b|\\bnghi k\\b|(?:theo doi|\\btd\\b)\\s+(?:u\\b|k\\b|ac tinh|ung thu)|(?:nghi|theo doi|\\btd\\b)\\s+(?:tu\\s+|do\\s+|u\\s+)?(?:gist|carcinomatosis|lymphom[a-z]*|sarcom[a-z]*)|gist\\b[^|]*(?:nghi|theo doi|\\btd\\b)|(?:theo doi|\\btd\\b)[^|]*\\b(?:gist|carcinomatosis|lymphom[a-z]*)\\b|tran dich[^|]*nghi ac|\\bu (?:dac )?sau phuc mac\\b|\\bu gan\\b|\\bu tuy\\b)[^|]* \\| ",
                "^(?!.*\\b(?:u mo|lipoma|u nang|u mac treo|u lanh|u nhu|u ba|u thanh bung|u duoi da|u dang polyp|peuzt|peutz|condyloma|polyp)\\b).*\\bu (?:cua |lon |to |nho |sui |loet )*(?:truc trang|ong hau mon|dai trang|manh trang|hoi manh trang|sigma|goc gan|goc lach|da day|hang vi|hang mon vi|mon vi|than vi|phinh vi|tam vi|ruot non|ta trang|hoi trang|hong trang|thuc quan|duong mat)\\b[^|]* \\| ",
                "(?:td u bang quang|nghi do u bang quang)[^|]* \\| "
            ],
            "excludeDiagPatterns": []
        },
        {
            "key": "K64",
            "icdCode": "K64",
            "label": "Bệnh trĩ (nội / ngoại / hỗn hợp / xuất huyết)",
            "shortLabel": "Bệnh trĩ (K64)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:(?<!dieu )(?<!vi )(?<!hoa )(?<!xa )(?<!xu )\\btri\\b|bui tri|sa tri)"
            ]
        },
        {
            "key": "K60_K61_FISTULA",
            "icdCode": "K60.3–K61 / L05",
            "label": "Rò hậu môn, Áp xe cạnh hậu môn & Xoang lông cùng cụt",
            "shortLabel": "Rò HM / Áp xe / Xoang lông (K60–K61)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:ro hau mon|ro canh (?:trai |phai |truoc |sau )?hau mon|ro truc trang|ro luan|ro luon|viem mu canh hau mon|xoang.*long|pilonidal|ro cung cut|ro vung cung cut|ro vung mong|(?:ap xe|abcess|abscess)[^|]*(?:hau mon|truc trang|tang sinh mon|cung cut|vung mong|ro )|(?:dan luu ap xe hau mon))"
            ]
        },
        {
            "key": "A63_0",
            "icdCode": "A63.0",
            "label": "Condyloma / Sùi mào gà hậu môn",
            "shortLabel": "Condyloma hậu môn (A63.0)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:condyloma|sui mao ga|u nhu hau mon)"
            ],
            "excludeDiagPatterns": [
                "^hep hau mon"
            ]
        },
        {
            "key": "K60_K62_OTHER",
            "icdCode": "K60.0–K62",
            "label": "Bệnh hậu môn – trực tràng lành tính khác (Nứt, Hẹp, Sa)",
            "shortLabel": "Nứt / Hẹp / Sa HM-TT (K60–K62)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:nut hau mon|nut ke hau mon|hep hau mon|sa truc trang|sa hau mon truc trang|sa san chau|da thua hau mon|u hau mon|u lon ong hau mon|sa niem truc trang|tui thua truc trang|rectocele|di vat.*truc trang|rach co that|loet truc trang|hep mieng noi truc trang|ro bang quang truc trang|ro am dao truc trang)"
            ],
            "excludeDiagPatterns": [
                "\\bpolyp\\b"
            ]
        },
        {
            "key": "K40",
            "icdCode": "K40",
            "label": "Thoát vị bẹn & đùi",
            "shortLabel": "Thoát vị bẹn (K40)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:thoat vi ben|thoat vi dui)"
            ]
        },
        {
            "key": "K42_K44",
            "icdCode": "K42–K44",
            "label": "Thoát vị rốn, vết mổ cũ, thành bụng & khe hoành",
            "shortLabel": "Thoát vị rốn / vết mổ / thành bụng (K42–K44)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:thoat vi|nhao thanh bung|khuyet thanh bung)"
            ]
        },
        {
            "key": "K80_K83",
            "icdCode": "K80–K83",
            "label": "Sỏi & bệnh lý túi mật – đường mật",
            "shortLabel": "Sỏi & Bệnh lý Túi mật (K80–K83)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:tui mat|duong mat|ong mat chu|soi mat|nang gan|ap xe gan)"
            ]
        },
        {
            "key": "K35_K56_K65",
            "icdCode": "K35, K56, K65",
            "label": "Cấp cứu bụng (Viêm ruột thừa, Tắc ruột, Thủng tạng rỗng)",
            "shortLabel": "Ruột thừa / Tắc ruột / Cấp cứu (K35–K65)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:ruot thua|tac ruot|ban tac ruot|thung da day|thung tang rong|thung ruot|viem phuc mac|xoan dai trang|long ruot|long dai trang|long hoi manh trang|thoat vi noi|hoai tu ruot|xuat huyet tieu hoa|xuat huyet noi|chan thuong bung|go dinh|di vat.*(?:dai trang|hoi trang|da day|xuyen thanh))"
            ],
            "excludeDiagPatterns": [
                "(?:viem|thung|ap xe|ro)[^|]*tui thua(?![^|]*(?:da mo|da phau thuat|da pt\\b|thuc quan))"
            ]
        },
        {
            "key": "K57",
            "icdCode": "K57",
            "label": "Bệnh túi thừa đại tràng (viêm, thủng, áp xe, rò)",
            "shortLabel": "Bệnh túi thừa đại tràng (K57)",
            "malignancy": "benign",
            "target": "diag",
            "patterns": [
                "(?:tui thua(?![^|]*thuc quan))"
            ],
            "excludeDiagPatterns": [
                "tui thua[^|]*(?:da mo|da phau thuat|da pt\\b)"
            ]
        },
        {
            "key": "K21_D12_E66_BENIGN",
            "icdCode": "K21–K22, K25–K28, D12, D17, E66, Q64.4, K91.8",
            "label": "Tiêu hóa trên lành tính, Polyp ĐTT, U mỡ, Béo phì & Biến chứng sau mổ",
            "shortLabel": "TH trên lành / Polyp / U mỡ (K21–D12–E66)",
            "malignancy": "benign",
            "target": "diag_or_method",
            "patterns": [
                "(?:co that tam vi|mat kha nang gian cua tam vi|trao nguoc|gerd|beo phi|polyp|tui thua|viem dai trang|crohn|viem loet dai|loet da day|hep mon vi|hep hanh ta trang|hep mieng noi|ro mieng noi|hep ta trang|u lanh|nang |u mac treo|lipoma|u mo|buou mo|u thanh bung|u duoi da|u ba|ro ron|viem mo te bao|u nang mong|nieu ron|u tuyen(?! giap| tien liet| vu)|u dang polyp)"
            ]
        },
        {
            "key": "OTHER",
            "icdCode": "Khác",
            "label": "Bệnh lý ngoại khoa khác / cần rà soát",
            "shortLabel": "Ngoại khoa khác",
            "malignancy": "other",
            "target": "fallback",
            "patterns": []
        }
    ],
    "conditionRules": [
        {
            "key": "stoma_after_cancer",
            "label": "Đóng/mở HMNT sau mổ ung thư ĐTT",
            "icdGroup": "Z43_Z93",
            "malignancy": "benign",
            "patterns": [
                "(?:hoi trang ra da|hong trang ra da|hau mon nhan tao|\\bhmnt\\b|dong hoi trang|dong hong trang|tai lap luu thong|dong stoma|sa hmnt|hep hmnt|hartmann reversal|sua hmnt)"
            ],
            "requireCancerHistory": true
        },
        {
            "key": "stoma_other",
            "label": "Đóng/mở HMNT lành tính / nguyên nhân khác",
            "icdGroup": "Z43_Z93",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "submucosal_lstng_tumor",
            "label": "U dưới niêm / U LST tiêu hóa (nghi ác – chưa GPB)",
            "icdGroup": "D37_D48",
            "malignancy": "suspected",
            "patterns": [
                "(?:u duoi niem|\\bu lst\\b|lst-?ng|lst-?g)"
            ]
        },
        {
            "key": "suspected_malignant_nogpb",
            "label": "U nghi ác / chưa rõ bản chất (phân loại tạm, chưa có GPB)",
            "icdGroup": "D37_D48",
            "malignancy": "suspected",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "hemorrhoid_all",
            "label": "Bệnh trĩ (độ III–IV / hỗn hợp / thuyên tắc)",
            "icdGroup": "K64",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "pilonidal_sinus",
            "label": "Xoang tổ lông / Rò cùng cụt (Pilonidal)",
            "icdGroup": "K60_K61_FISTULA",
            "malignancy": "benign",
            "patterns": [
                "(?:xoang.*long|pilonidal|ro cung cut|ro vung cung cut|xoang cung cut)"
            ]
        },
        {
            "key": "perianal_abscess",
            "label": "Áp xe cạnh hậu môn",
            "icdGroup": "K60_K61_FISTULA",
            "malignancy": "benign",
            "patterns": [
                "(?:ap xe|apxe|abcess|abscess|viem mu canh hau mon)"
            ]
        },
        {
            "key": "anal_fistula",
            "label": "Rò hậu môn (đơn giản / phức tạp / tái phát)",
            "icdGroup": "K60_K61_FISTULA",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "colon_cancer_sigmoid",
            "label": "Ung thư đại tràng sigma",
            "icdGroup": "C18",
            "malignancy": "malignant",
            "patterns": [
                "sigma"
            ]
        },
        {
            "key": "colon_cancer_right",
            "label": "Ung thư đại tràng phải / Manh tràng / Góc gan",
            "icdGroup": "C18",
            "malignancy": "malignant",
            "patterns": [
                "(?:phai|manh trang|goc gan|dai trang len)"
            ]
        },
        {
            "key": "colon_cancer_left_other",
            "label": "Ung thư đại tràng trái / Ngang / Góc lách / Khác",
            "icdGroup": "C18",
            "malignancy": "malignant",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "inguinal_hernia",
            "label": "Thoát vị bẹn (một bên / hai bên / tái phát)",
            "icdGroup": "K40",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "rectal_cancer",
            "label": "Ung thư trực tràng & ống hậu môn",
            "icdGroup": "C19_C21",
            "malignancy": "malignant",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "gallbladder_biliary",
            "label": "Sỏi túi mật & Viêm túi mật / Đường mật",
            "icdGroup": "K80_K83",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "peritoneal_carcinomatosis_sarcoma",
            "label": "Carcinomatosis phúc mạc, Sarcoma & Lymphoma ổ bụng",
            "icdGroup": "C15_C26_OTHER",
            "icdCode": "C48 / C49 / C78 / C81–C85",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                "(?:carcinomatosis|carcimatosis|sarcom[a-z]*|lymphom[a-z]*|sau phuc mac|di can phuc mac)"
            ]
        },
        {
            "key": "gist_tumor",
            "label": "GIST / U mô đệm đường tiêu hóa",
            "icdGroup": "C15_C26_OTHER",
            "icdCode": "C16 / C17 / C20",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                "(?:\\bgist\\b|u mo dem)"
            ]
        },
        {
            "key": "esophageal_cancer",
            "label": "Ung thư thực quản",
            "icdGroup": "C15_C26_OTHER",
            "icdCode": "C15",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                "thuc quan"
            ]
        },
        {
            "key": "gastric_cancer",
            "label": "Ung thư dạ dày",
            "icdGroup": "C15_C26_OTHER",
            "icdCode": "C16",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                "(?:da day|hang vi|than vi|phinh vi|tam vi|mon vi|bo cong|mieng noi vi trang)"
            ]
        },
        {
            "key": "small_bowel_cancer",
            "label": "Ung thư ruột non & tá tràng",
            "icdGroup": "C15_C26_OTHER",
            "icdCode": "C17",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                "(?:ruot non|ta trang|hoi trang|hong trang)"
            ]
        },
        {
            "key": "hpb_cancer",
            "label": "Ung thư gan, đường mật & tụy",
            "icdGroup": "C15_C26_OTHER",
            "icdCode": "C22–C25",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                "(?:\\bgan\\b|duong mat|tui mat|ong mat|klatskin|vater|\\btuy\\b)"
            ]
        },
        {
            "key": "other_gi_cancer",
            "label": "Ung thư tiêu hóa & ác tính khác",
            "icdGroup": "C15_C26_OTHER",
            "icdCode": "C26",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "non_gi_invasive_cancer",
            "label": "Ung thư ngoài tiêu hóa xâm lấn / mổ phối hợp",
            "icdGroup": "C50_C80_NON_GI_INVASIVE",
            "icdCode": "C53, C56, C67…",
            "malignancy": "malignant",
            "target": "diag",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "ventral_umbilical_hernia",
            "label": "Thoát vị rốn, vết mổ cũ & thành bụng",
            "icdGroup": "K42_K44",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "condyloma_anal",
            "label": "Condyloma / Sùi mào gà hậu môn",
            "icdGroup": "A63_0",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "benign_anorectal_other",
            "label": "Nứt kẽ, Hẹp hậu môn, Sa trực tràng – sàn chậu",
            "icdGroup": "K60_K62_OTHER",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "acute_abdomen_appendix",
            "label": "Viêm ruột thừa, Tắc ruột & Cấp cứu bụng",
            "icdGroup": "K35_K56_K65",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "colonic_diverticular_disease",
            "label": "Bệnh túi thừa đại tràng (viêm, thủng, áp xe, rò)",
            "icdGroup": "K57",
            "icdCode": "K57",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "colorectal_polyp",
            "label": "Polyp đại trực tràng & ống hậu môn",
            "icdGroup": "K21_D12_E66_BENIGN",
            "icdCode": "D12 / K62.1 / K63.5",
            "malignancy": "benign",
            "patterns": [
                "(?:(?:polyp|u dang polyp)[^|]*(?:dai trang|truc trang|ong hau mon|hau mon|manh trang|sigma|goc gan|goc lach|dtt)|(?:dai trang|truc trang|ong hau mon|hau mon|manh trang|sigma)[^|]*(?:polyp|u dang polyp))"
            ]
        },
        {
            "key": "benign_upper_gi_polyp_cyst",
            "label": "Tiêu hóa trên lành tính, U mỡ, Béo phì & Biến chứng sau mổ",
            "icdGroup": "K21_D12_E66_BENIGN",
            "malignancy": "benign",
            "patterns": [
                ".*"
            ]
        },
        {
            "key": "other_surgical",
            "label": "Bệnh lý ngoại khoa khác",
            "icdGroup": "OTHER",
            "malignancy": "other",
            "patterns": [
                ".*"
            ]
        }
    ]
};
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = taxonomy;
    }
    root.DISEASE_TAXONOMY_2026 = taxonomy;
})(typeof window !== 'undefined' ? window : globalThis);
