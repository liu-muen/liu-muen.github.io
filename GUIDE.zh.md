# 學術個人網站建置指南

這份指南帶你從「哈佛式履歷觀念」一路走到「網站上線與長期維護」。每一段都先講觀念,再給具體步驟。

---

## 第 0 章 先建立整體圖像

你要做的事,本質上是三層東西疊在一起:

```
內容 (data/*.json)  ──►  產生器 (build.mjs)  ──►  網站 (dist/*.html)  ──►  GitHub Pages(網址)
   你只改這裡              幾乎不用動               自動產生,不要手改         免費託管
```

**核心觀念:內容與外觀分離。** 履歷資料只寫一次(JSON),網頁版 CV、一頁履歷、中英文版本都由同一份資料生成。以後新增一篇論文,只改一個檔案,所有頁面同步更新。這也是學術界常見的「single source of truth」做法。

### 為什麼選這個技術方案

| 考量 | 做法 | 好處 |
|---|---|---|
| 穩定、通用 | 輸出純 HTML + CSS,沒有框架,沒有外部套件 | 十年後仍能開啟,沒有套件過期或安全更新的負擔 |
| 好維護 | 資料是 JSON,Node 內建功能即可建置 | 不需 `npm install`,不會有相依套件壞掉 |
| 免費上線 | GitHub Pages | 不用租主機,網址為 `你的帳號.github.io` |
| 雙語 | `data/en.json` 與 `data/zh.json` 各一份 | 兩種語言可獨立調整措辭,不受翻譯對應限制 |
| 產出 PDF | 瀏覽器列印 → 另存 PDF,有專用列印樣式 | 不需額外工具,版面可預測 |

不選 React、Next.js 等框架的原因:履歷網站內容很少改動,框架帶來的複雜度與升級成本大於好處。

---

## 第 1 章 履歷觀念:Resume 與 CV 的差別

| | Resume(一頁履歷) | CV(學術履歷) |
|---|---|---|
| 用途 | 業界求職、實習、獎學金、一般申請 | 博士班申請、研究職、教職、學術獎助 |
| 長度 | 1 頁 | 無限制,隨資歷成長 |
| 內容取捨 | 只放與目標最相關的 | 完整紀錄所有學術活動 |
| 本站頁面 | `resume.html` | `cv.html` |

### 哈佛風格(OCS 慣例)的要點

- **反向時間序**:最新的放最上面。
- **每條經歷用動詞開頭,並盡量量化成果**。例如「將資料驗證時間縮短 40%」比「負責資料驗證」有力。
- **不放照片、年齡、性別、婚姻狀況**(美國慣例,避免歧視風險)。台灣或其他地區的投遞要求不同時,以對方要求為準。
- 版面簡潔、字體單一、留白適中。
- 學術 CV 常見順序:學歷 → 研究 → 著作 → 報告 → 教學 → 工作 → 獎項 → 服務 → 技能。

> 這些是通用慣例而非強制規定。申請不同單位前,請先看對方的格式要求。

### 本站如何同時產生兩種文件

每個項目都可以加上 `"resume": true`。**CV 頁面顯示全部項目,Resume 頁面只顯示標記為 true 的項目。** 你不用維護兩份履歷。

---

## 第 2 章 工具與基本概念

| 名詞 | 白話解釋 |
|---|---|
| **靜態網站** | 網頁都是事先做好的 HTML 檔,伺服器只負責遞送,沒有資料庫。快、便宜、安全、不易壞。 |
| **JSON** | 一種純文字資料格式。`"name": "值"` 成對出現,字串用雙引號,項目之間用逗號。 |
| **Git** | 版本控制工具。每次「commit」就是替整個專案拍一張快照,可隨時回到過去。 |
| **GitHub** | 放 Git 專案的網站。你的專案存在這裡,同時是備份與公開入口。 |
| **Repository(repo)** | 一個專案資料夾加上它的完整歷史。 |
| **GitHub Pages** | GitHub 提供的免費靜態網站託管。 |
| **GitHub Actions** | GitHub 上的自動化。本站設定為:你一推送,它就自動建置並發布。 |
| **Node.js** | 讓 JavaScript 能在電腦上執行的環境,這裡只用來跑 `build.mjs`。 |

---

## 第 3 章 專案結構

```
website/
├── data/
│   ├── en.json          ← 英文內容(含介面文字)
│   └── zh.json          ← 繁體中文內容
├── src/style.css        ← 外觀(顏色、字體、列印版面)
├── public/              ← 需要時自己建立:放 PDF、照片等原樣複製的檔案
├── build.mjs            ← 產生器
├── scripts/serve.mjs    ← 本機預覽伺服器
├── .github/workflows/deploy.yml  ← 自動部署設定
└── dist/                ← 產生的網站(自動生成,已被 .gitignore 排除)
```

### JSON 資料的區塊

| 區塊 | 用途 |
|---|---|
| `ui` | 介面文字(導覽列、章節標題、按鈕)。翻譯在這裡改。 |
| `profile` | 姓名、標題、聯絡方式、簡介、連結、PDF 路徑 |
| `education` `research` `experience` | 學歷、研究、工作,含起訖日期與條列 |
| `publications` `presentations` | 著作與學術報告 |
| `teaching` `awards` `service` `skills` | 教學、獎項、服務、技能 |
| `projects` | 專案(含 GitHub 連結與技術標籤) |

日期寫 `"2024-09"` 或 `"2024"`,系統會依語言轉成「Sep 2024」或「2024年9月」。進行中的項目把 `end` 設為 `null`,會顯示「Present / 至今」。

---

## 第 4 章 完整流程(從零到上線)

### 步驟 1:在本機預覽範例

安裝 [Node.js](https://nodejs.org)(選 LTS 版本),然後在終端機執行:

```bash
cd /Users/lochenwu/Downloads/CV/website
npm run dev
```

開啟 <http://localhost:4173>。存檔後重新整理即可看到變更。按 `Ctrl+C` 停止。

### 步驟 2:換成你自己的資料

1. 先改 `data/en.json`:逐區塊替換範例內容。
2. 再改 `data/zh.json`,**結構要和英文版一致**(同樣的區塊與項目數量)。
3. 執行 `npm run build`,若兩邊項目數量不一致,會出現警告。
4. 想讓某項目出現在一頁履歷,加上 `"resume": true`;不想要就設 `false`。

撰寫時的建議:

- 先寫英文版(多數申請單位看英文),再寫中文版,措辭不必逐字對應。
- 保持誠實與可驗證。頂尖學校的審查者會查證履歷內容。
- 先放完整版,再依申請對象用 `resume` 旗標挑選。

### 步驟 3:調整外觀

打開 `src/style.css`,最上方的 `:root` 區塊可改主色(`--accent`)與字體。列印用的 `@page` 可把 `A4` 改成 `Letter`(申請美國單位時)。

### 步驟 4:產生 PDF

1. 開啟 `http://localhost:4173/en/resume.html`(或 `cv.html`)。
2. 點「Print / Save as PDF」,目的地選「另存為 PDF」。
3. 在列印設定中:**取消勾選「頁首和頁尾」**,縮放維持 100%,邊界用預設。
4. 把 PDF 存成 `public/files/resume-en.pdf` 等檔名。
5. 在 JSON 的 `profile.files` 填入路徑:

```json
"files": { "cv": "files/cv-en.pdf", "resume": "files/resume-en.pdf" }
```

重新建置後,頁面會出現「下載 PDF」按鈕。

### 步驟 5:建立 GitHub 帳號與 repo

1. 註冊 [github.com](https://github.com)。帳號名稱會成為網址的一部分,建議用專業的名稱。
2. 建立新 repo。兩種命名選擇:
   - `你的帳號.github.io` → 網址為 `https://你的帳號.github.io/`(個人主頁,推薦)
   - 任意名稱,例如 `cv` → 網址為 `https://你的帳號.github.io/cv/`(本站使用相對路徑,兩種都能運作)
3. 設為 Public(GitHub Pages 免費版需要公開 repo)。

### 步驟 6:上傳程式碼

在 `website/` 資料夾內:

```bash
git init -b main
git add .
git commit -m "Initial site"
git remote add origin https://github.com/你的帳號/你的repo.git
git push -u origin main
```

### 步驟 7:開啟 GitHub Pages

1. 進入 repo 的 **Settings → Pages**。
2. **Build and deployment → Source** 選 **GitHub Actions**。
3. 到 **Actions** 分頁,等「Deploy to GitHub Pages」變綠色(約 1 分鐘)。
4. 網址會顯示在 Pages 設定頁。

之後每次更新內容,只要:

```bash
git add .
git commit -m "Add new publication"
git push
```

網站就會自動更新。

### 步驟 8(選用):自訂網域

買網域(如 `yourname.com`)後,在 Pages 設定填入 Custom domain,並依 GitHub 指示設定 DNS。可勾選 Enforce HTTPS。

---

## 第 5 章 GitHub 上放什麼:公開與私人的界線

一個常見做法是把 GitHub 當作「學術與作品的公開資料庫」。建議的分類:

| 適合公開 | 不要公開 |
|---|---|
| 個人網站 repo(本專案) | 護照、身分證、地址、電話 |
| 課程專案、研究程式碼(有授權者) | 成績單原檔、推薦信、含個資的文件 |
| 論文預印本、海報、簡報(確認版權) | 尚未發表且導師要求保密的研究 |
| 開源小工具、筆記、教學資源 | 含 API 金鑰、密碼的程式碼 |

實用提醒:

- 專案內的 `private/` 資料夾已被 `.gitignore` 排除,可放你不想上傳的原始檔。
- **請勿把你現有的履歷 PDF、自傳等原始檔直接放進公開 repo。** 它們可能含有電話、住址等個資。
- 一旦推送到公開 repo,即使之後刪除,歷史紀錄中仍可能被找到。推送前先檢查。
- 為專案加上授權(`LICENSE`),程式碼常用 MIT;文件與論文則自行決定。
- 重要專案的 repo 寫好 `README.md`:這是做什麼的、怎麼執行、結果是什麼。審查者常會點開看。
- 在 GitHub 個人頁面 pin 你最想展示的 3–6 個 repo。

---

## 第 6 章 雙語(i18n)如何運作

- 網址分成 `/en/` 與 `/zh/`,每一頁右上角有語言切換鈕,會跳到另一語言的同一頁。
- 首頁 `/` 會依瀏覽器語言自動導向(中文系統去 `/zh/`,其他去 `/en/`)。
- 每頁都有 `hreflang` 標記,告訴搜尋引擎兩個語言版本互相對應。
- `<html lang>` 對中文使用 `zh-Hant`(繁體),有助於螢幕閱讀器與字體選擇。
- 要新增第三種語言:新增 `data/ja.json`,並把 `build.mjs` 頂端的 `LANGS` 加上 `'ja'`。

---

## 第 7 章 長期維護清單

| 時機 | 要做的事 |
|---|---|
| 發表論文或完成專案 | 在兩份 JSON 新增項目,推送 |
| 申請季前 | 更新 `profile.updated`、檢查連結、重新輸出 PDF |
| 每學期 | 更新課程、助教、獎項 |
| 每年 | 刪減過時或不重要的條目,保持精煉 |
| 換電腦 | `git clone` 你的 repo 即可,資料與網站都在 |

常見問題:

- **改了 JSON 沒變化**:確認有存檔;`npm run dev` 要重新整理瀏覽器;JSON 少逗號或引號會讓建置失敗,錯誤訊息會顯示在終端機。
- **推送後網站沒更新**:到 Actions 分頁看是否失敗;確認 Pages 的 Source 是 GitHub Actions。
- **中文 PDF 字型不對**:PDF 使用你電腦的字型。Mac 預設會使用蘋方,通常不需處理。
- **GitHub Pages 要錢嗎**:公開 repo 免費。

---

## 第 8 章 可以再進階的方向

- 加入個人照片:放進 `public/`,於首頁加上 `<img>`(記得壓縮檔案大小)。
- 加入 Google Analytics 或其他統計:注意隱私與同意橫幅需求。
- 論文改由 BibTeX 匯入,避免手動輸入。
- 若未來內容變多,再考慮遷移到 Astro 或 Hugo。因為資料已經是結構化 JSON,遷移成本很低。
