"""從 work/tanaka（例句）與 work/aozora（青空文庫純文字）挑出訓練用的句子。"""
import collections
import glob
import pathlib
import random
import re

AUTHORS = "000026 000035 000040 000081 000121 000291 001030 001095 001475 001779".split()  # 都已進入公有領域
OLD_SPELLING = re.compile("ゐ|ゑ|だらう|でせう|ませう|[いきしちにひみりぎじび]やう|さうな|さうに|[思言云]ふ|[云言]つ|つて|なつた")
random.seed(3)
by_author = collections.defaultdict(set)

for author in AUTHORS:
    for file in sorted(glob.glob(f"work/aozora/cards/{author}/files/**/*.txt", recursive=True)):
        raw = pathlib.Path(file).read_bytes()
        try:
            text = raw.decode("cp932")
        except UnicodeDecodeError:
            text = raw.decode("utf-8", "ignore")
        parts = re.split("-{20,}", text)
        text = (parts[2] if len(parts) > 2 else text).split("底本：")[0]
        if len(OLD_SPELLING.findall(text)) > max(1, len(text) / 4000):
            continue
        text = re.sub("［＃.*?］|《.*?》|｜", "", text)
        sentences = {s.strip("　 、—…") for s in re.split("[\n。！？「」『』（）]", text)}
        sentences = sorted(s for s in sentences if 5 <= len(s) <= 40 and re.search("[ぁ-ん]", s) and not re.search("[A-Za-z0-9※〔]", s))
        random.shuffle(sentences)
        by_author[author].update(sentences[:200])  # 每本最多 200 句，免得學到書裡的人名

result = []
for sentences in by_author.values():
    sentences = sorted(sentences)
    random.shuffle(sentences)
    result += sentences[:12000]
random.shuffle(result)
pathlib.Path("work/literature.txt").write_text("\n".join(result), encoding="utf-8")
print(len(result), "句")
