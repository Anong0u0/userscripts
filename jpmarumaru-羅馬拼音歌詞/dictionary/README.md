# dictionary.txt 怎麼來的

`../dictionary.txt` 是訓練產物，不要手改。流程固定亂數，從同一批句子重跑會得到完全相同的檔案。

以 IPADIC 為底，刪掉純漢字名詞、片假名名詞、人名和地名（網站的注音已標出漢字詞的邊界），再用 36 萬句標註調整成本。標註只採用 Sudachi 與 UniDic 意見一致的位置。空格規則見 [spacing.md](spacing.md)。

## 加詞或修正斷詞

- 歌詞常見說法：加到 `phrases.txt`，`|` 表示要空。
- IPADIC 沒有的動詞、形容詞、助詞：加到 `words.mjs`。

加完執行 `npm run train`，約兩分鐘，再到 repo 根目錄跑 `npm test`。

## 從頭重建

```sh
npm install
git clone https://github.com/odashi/small_parallel_enja work/tanaka
git clone https://github.com/aozorahack/aozorabunko_text work/aozora
npm run build
```

需要 Node 22、Python 3 和約 5 GB 記憶體。使用的版本是 small_parallel_enja `312408a`、aozorabunko_text `0984f7d`。`corpus.py` 抽樣方式後來固定過檔案順序，所以重抽的句子會和現行字典用的略有不同。

| 檔案 | 用途 |
|---|---|
| `corpus.py` | 從青空文庫挑新假名句子 |
| `label.mjs`、`rules.mjs`、`fixed.txt` | 標註，並產生假名改寫、省略助詞的變體 |
| `ipadic.mjs`、`model.mjs` | 讀 IPADIC；詞類、空格規則與解碼 |
| `words.mjs`、`readings.txt`、`missing.txt` | 補的詞；常用漢字詞的讀音；IPADIC 缺的動詞與形容詞 |
| `train.mjs`、`pack.mjs` | 訓練；輸出 |

## 來源與授權

IPADIC（[授權](../dictionary.LICENSE.txt)）、Tanaka Corpus（CC BY）、青空文庫的公有領域作品。Sudachi（Apache-2.0）與 UniDic 只在標註時使用，不包含在輸出裡。
