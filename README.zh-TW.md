[English](README.md) | **台灣繁體中文**

# ProtonDB Badges 🎮

[![Latest Release](https://img.shields.io/github/v/release/bschelst/protondb-decky?label=version)](https://github.com/bschelst/protondb-decky/releases)
[![License](https://img.shields.io/github/license/bschelst/protondb-decky)](LICENSE)
[![Decky Loader](https://img.shields.io/badge/Decky-Loader-blue)](https://github.com/SteamDeckHomebrew/decky-loader)

在您的 Steam 收藏庫與商店頁面顯示**可點擊的 ProtonDB 徽章**，並提供**提交**按鈕讓您直接從遊戲模式回報、**相容性分析**彈窗（運作狀態、回報趨勢、Proton 版本分佈與建議啟動選項），以及收藏庫遊戲封面上的**狀態圖示**。徽章與分析功能亦會以覆蓋層形式顯示於 **Steam 商店頁面**。

![Dead by Daylight - Badge](./assets/20260520220425_1.jpg)

| | |
|:---:|:---:|
| ![Details](./assets/20260520220435_1.jpg) | ![Reports](./assets/20260520220451_1.jpg) |
| 詳細資訊分頁 | 回報紀錄分頁 |
| ![Versions](./assets/20260520220504_1.jpg) | ![Settings](./assets/20260520220511_1.jpg) |
| 版本分頁 | 設定分頁 |
| ![Library Grid](./assets/20260520220606_1.jpg) | ![Store Page](./assets/20260520220626_1.jpg) |
| 收藏庫狀態圖示 | 商店頁面覆蓋層 |

---

## ⚙️ 功能說明

ProtonDB Badges 會透過 ProtonDB API 擷取 ProtonDB 評級，並將其作為可點擊的徽章覆蓋顯示在每款遊戲的收藏庫頁面中。點擊徽章即可開啟對應的 ProtonDB 頁面。

本外掛程式為原版 *protondb-decky* 外掛程式的持續維護擴充版本，並新增了**提交（Submit）**按鈕，讓使用者能**直接從遊戲模式**的收藏庫中提交 ProtonDB 回報，無需開啟瀏覽器。  
提交按鈕可在外掛程式設定中啟用或停用。

---

## ✨ 開發緣由

原版 protondb-decky 外掛程式已停止維護並封存。此外，提交 ProtonDB 回報過去需要在遊戲模式之外執行多個手動步驟。

建立本外掛程式的目的在於：
- 讓 ProtonDB 徽章持續能在 Steam Deck／Steam 用戶端大螢幕模式下使用。
- 簡化回報提交流程。
- 允許直接從遊戲模式中的遊戲頁面提交回報。
- 在 Steam 商店頁面顯示徽章。（僅限 Steam Deck）

---

## 🛠️ 功能與選項

所有設定均位於快速存取選單中，並依下方分組排列：

**收藏庫（Library）**
- **在遊戲頁面啟用徽章**：顯示或隱藏遊戲頁面上的徽章。
- **停用提交功能**：隱藏用於向 ProtonDB 提交回報的按鈕。
- **徽章大小**：標準（Regular）、小型（Small）或極簡（Minimalist，僅圖示）。
- **徽章位置**：遊戲橫幅（Hero）周圍的多個位置選項。
- **圓角設計**：將徽章及其按鈕邊角設為圓角。
- **收藏庫狀態圖示**：在收藏庫格線的遊戲封面上顯示狀態圓點。
- **僅在選取遊戲時顯示圖示**：未選取時保持封面簡潔。
- **圖示位置**：設定圓點位於封面的哪一個角落。

**商店（Store）**
- **在商店頁面啟用徽章**：在 Steam 商店頁面上以覆蓋層形式顯示徽章。
- **商店徽章大小**與**商店徽章位置**：可與收藏庫徽章分開設定。

**進階功能（Enhanced Features）**
- **顯示分析按鈕**：開啟相容性分析的長條圖圖示。

**快取（Caching）**
- **清除 ProtonDB 快取**：清除已儲存的資料並重新擷取。當評級顯示似乎停滯未更新時相當有用。

### 📖 使用說明

點擊外掛程式中的**使用說明（Instructions）**按鈕可開啟完整指南，詳細說明各項設定與提交回報的方法：

https://protondb.schelstraete.org/instructions

該頁面提供 29 種語言，會依您的瀏覽器語言自動顯示，並附有語言選擇器可供切換。


---

## 📊 相容性分析

ProtonDB 徽章旁的「分析」按鈕（長條圖圖示）可開啟由社群回報驅動的詳細相容性分析。按鈕顏色代表目前的運作狀態：

- **綠色** — 根據近期回報，遊戲可正常運作
- **紅色** — 遊戲無法運作或存在嚴重問題
- **灰色** — 資料不足，無法判斷狀態

> 注意：這些顏色反映的是遊戲*目前是否能運作*，與評量遊戲*執行表現如何*的 ProtonDB 等級（Platinum／Gold／Silver／Bronze／Borked）不同。

### 分頁說明

| 分頁 | 說明 |
|-----|-------------|
| **詳細資訊（Details）** | 運作狀態、信心分數、趨勢方向、資料新鮮度與警告訊息 |
| **回報紀錄（Reports）** | 回報歷史圖表（過去 5 年），顯示每月正面與負面回報數量，以及最近 20 筆個別回報 |
| **版本（Versions）** | Proton 版本分佈 — 各版本的回報數量與成功率，並標示目前的 Steam Deck 預設版本 |
| **設定（Settings）** | 從社群正面回報中擷取的啟動選項。點擊**複製**可將選項複製到剪貼簿，或按下套用自動套用選項 |

### 收藏庫狀態圖示

收藏庫格線中的遊戲封面上會顯示小型狀態圖示：

- **綠色原子** — 遊戲應可在 Linux 上運作
- **紅色原子** — 遊戲損毀或無法運作
- **灰色原子** — 未知或資料不足

這些圖示會在外掛程式啟動後於背景自動載入。您尚未瀏覽過的遊戲可能需要幾分鐘才會顯示，因為系統會分批擷取資料以避免 API 負載過高。

### 設定提示

「設定（Settings）」分頁會顯示其他使用者成功執行該遊戲時所使用的環境變數。僅會收錄來自正面回報（Platinum／Gold／Silver）的選項，且每個選項至少須出現於 2 筆回報中。

使用範例：
```
PROTON_ENABLE_NVAPI=1 %command%
```

---

## ⚠️ 限制事項

**ProtonDB 裝置註冊**  
首次提交回報時，您需要在桌面模式開啟 ProtonDB 網站以註冊您的裝置。這是 ProtonDB 網站本身的限制，僅需執行一次即可。

**Steam 商店頁面 ProtonDB 徽章**  
- 目前徽章以覆蓋層形式顯示，外觀與收藏庫中的徽章不盡相同。
- 目前無法使用外接控制器點擊此徽章。
- Linux／Bazzite 系統的商店頁面目前無法使用 ProtonDB 徽章，僅支援於 Steam Deck 上運作。（我需要確認是否有機會讓 Bazzite 也支援）

---

## 🌍 翻譯

本外掛程式內建 29 種語言，存放於 `src/localisation/` 並直接於本儲存庫維護。閘道上的使用說明頁面亦使用相同的字串。

若您發現任何錯誤或不自然的翻譯，歡迎提交 Pull Request。

---

## 🤖 AI 使用說明

AI 用於以下項目：
* 翻譯作業，透過 Google 翻譯完成（嚴格來說不算真正的 AI）[位於 Decky 外掛程式的 `src/localisation` 與後端]
* 掃描後端是否存在安全漏洞。[主要針對後端，但為了檢查後端也一併掃描了外掛程式，畢竟現今這是必要步驟 :'(]
* 後端的 CSS 最佳化。[僅限後端，不含 Decky 外掛程式]

---

## 🧪 相容性與測試

已於以下環境測試：
- **SteamOS 3.10** — Steam Deck LCD - Steam Machine - Decky Loader v3.2.10 - SteamClient023
- **Ubuntu 25.10** — Steam 大螢幕模式 - Decky Loader v3.2.10 - SteamClient023
- **Bazzite 43 (NVIDIA)** - Steam 大螢幕模式 - Decky Loader v3.2.10 - SteamClient023

尚未在 Steam Deck OLED 上測試，因為我沒有 Steam Deck OLED。歡迎寄一台給我。

---

## 💖 贊助支持

如果您覺得本外掛程式實用並想支持其持續開發，歡迎贊助我。

您的支持將有助於：
- 維護與錯誤修正  
- 新功能與改進  
- 開發新外掛程式的能力  

### ❤️ 支持本專案

- 🐙 **GitHub Sponsors**  
  https://github.com/sponsors/bschelst
- ☕ **Ko-fi**  
  https://ko-fi.com/bschelst
- ☕ **Buy Me a Coffee**  
  https://www.buymeacoffee.com/bschelst

---

## 🧩 系統需求

- Steam Deck、Steam Machine 或使用 Steam 大螢幕模式的 Linux PC
- 已安裝 Decky Loader


Decky Loader：  
https://github.com/SteamDeckHomebrew/decky-loader

---

## 📦 安裝方式（Decky Loader）

請透過 Decky 商店搜尋 ProtonDB badges，或依照下方手動安裝步驟：

1. 下載**最新的 `.zip` 發行版本**：
   https://github.com/bschelst/protondb-decky/releases

2. 開啟**遊戲模式**並啟動 **Decky Loader**。

3. 若尚未啟用，請在 Decky Loader 中啟用開發者模式。

4. 前往 **Decky 設定 → 外掛程式 → 從 ZIP 安裝**。

5. 選擇下載的 `protondb-decky-<version>.zip`。

6. 重新啟動 Steam 用戶端。

徽章將會自動顯示於您收藏庫中支援的遊戲上。

### 🔄 更新方式

若要更新，請透過 Decky Loader 安裝最新的 ZIP 檔案。  
現有的設定將會保留。
