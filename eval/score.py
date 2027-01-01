import collections, json, pathlib, random, unicodedata

import jiwer

data = pathlib.Path(__file__).parent / "data"
clips = {r["id"]: r for r in json.loads((data / "manifest.json").read_text())}


def norm(text):
    text = unicodedata.normalize("NFC", text).lower().replace("\u200d", "").replace("\u200c", "")
    return " ".join("".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in text).split())


def score(ids, hyp):
    ref, got = [norm(clips[i]["ref"]) for i in ids], [norm(hyp[i]) for i in ids]
    w = jiwer.process_words(ref, got)
    return 100 * w.wer, 100 * jiwer.cer(ref, got), 100 * w.deletions / (w.hits + w.substitutions + w.deletions)


systems = {p.stem[4:]: p for p in sorted(data.glob("out_*.jsonl"))} | {"whisper-small-sinhala": data / "whisper.jsonl"}
groups = {
    "read": lambda r: r["set"] == "read",
    "wild": lambda r: r["set"] == "wild",
    "  with English": lambda r: r["set"] == "wild" and r["english"],
    "  Sinhala only": lambda r: r["set"] == "wild" and not r["english"],
}
print(f"{'test':16}{'system':26}{'clips':>5} {'WER %':>6} {'(95% range)':>13} {'CER %':>6} {'missed %':>9}")
for group, member in groups.items():
    for name, path in systems.items():
        hyp = {r["id"]: r["hyp"] for r in map(json.loads, path.open()) if r["id"] in clips}
        ids = [i for i in hyp if member(clips[i])]
        if not ids:
            continue
        by = collections.defaultdict(list)
        for i in ids:
            by[clips[i]["speaker"]].append(i)
        random.seed(1)  # bootstrap over speakers, not clips
        runs = sorted(score([i for s in random.choices(list(by), k=len(by)) for i in by[s]], hyp)[0] for _ in range(200))
        wer, cer, missed = score(ids, hyp)
        print(f"{group:16}{name:26}{len(ids):5} {wer:6.1f} {runs[5]:6.1f}-{runs[194]:.1f} {cer:7.1f} {missed:8.1f}")
