import collections, gzip, io, json, pathlib, random, re, urllib.request
from concurrent.futures import ThreadPoolExecutor

import pyarrow.parquet as pq
import soundfile as sf

HF = "https://huggingface.co/"
READ = HF + "datasets/heymeowcat/SinhalaASR-Bench/resolve/58da2188f2080ec31afbdab7e8cf352db6c0b44f/"
WILD = HF + "datasets/shanaka95/SiWild/resolve/main/audio/"
here = pathlib.Path(__file__).parent
data = here / "data"
(data / "pcm").mkdir(parents=True, exist_ok=True)


def get(url, name):
    path = data / name
    if not path.exists():
        part = path.with_suffix(path.suffix + ".part")
        urllib.request.urlretrieve(url, part)
        part.rename(path)
    return path


def save(id, audio, rate):
    assert rate == 16000, rate
    (audio.mean(1) if audio.ndim > 1 else audio).astype("<f4").tofile(data / "pcm" / f"{id}.f32")
    return len(audio) / rate


config = (here.parent / "public" / "config.js").read_text()
base = HF + "TelegramMessenger/TinyASR/resolve/" + re.search(r'REVISION = "(\w+)"', config)[1] + "/models/"
shards = [f"data/read-0000{i}-of-00002.parquet" for i in (0, 1)]
jobs = [(READ + s, pathlib.Path(s).name) for s in shards]
jobs += [(READ + "predictions/whisper-small-sinhala.jsonl", "whisper.jsonl"), (WILD + "metadata.jsonl", "wild.jsonl")]
jobs += [(base + n + ".gz", n + ".gz") for n in ("gu-bn-pa-si-or-as.tzf", "silero_vad.onnx")]
with ThreadPoolExecutor(8) as pool:
    list(pool.map(lambda j: get(*j), jobs))
    wild = [json.loads(line) for line in (data / "wild.jsonl").open()]
    list(pool.map(lambda r: get(WILD + r["file_name"], "wild_" + r["file_name"]), wild))
for n in ("gu-bn-pa-si-or-as.tzf", "silero_vad.onnx"):
    (data / n).write_bytes(gzip.decompress((data / (n + ".gz")).read_bytes()))

out = []
for r in wild:
    seconds = save("w_" + r["id"], *sf.read(data / ("wild_" + r["file_name"]), dtype="float32"))
    out.append(dict(id="w_" + r["id"], set="wild", ref=r["text"], seconds=seconds, speaker=r["video_id"], english=r["has_english"]))

tables = [pq.read_table(data / pathlib.Path(s).name) for s in shards]
rows = [(i, j, r) for i, t in enumerate(tables) for j, r in enumerate(t.select(["id", "speaker", "duration", "text"]).to_pylist())]
random.seed(7)
random.shuffle(rows)
taken = collections.Counter()
picked = []
for row in rows:
    if taken[row[2]["speaker"]] < 8:
        taken[row[2]["speaker"]] += 1
        picked.append(row)
for i, j, r in sorted(picked, key=lambda p: p[:2]):
    seconds = save(r["id"], *sf.read(io.BytesIO(tables[i]["audio"][j].as_py()["bytes"]), dtype="float32"))
    out.append(dict(id=r["id"], set="read", ref=r["text"], seconds=seconds, speaker=r["speaker"], english=False))
(data / "manifest.json").write_text(json.dumps(out, ensure_ascii=False))
print(len(wild), "real-world clips,", len(picked), "read clips")
