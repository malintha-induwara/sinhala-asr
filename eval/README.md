# Accuracy test

Runs the website's own engine over 241 Sinhala clips and scores the result. Use it to check whether a new model is really better before shipping it.

```bash
python3 -m venv .venv && .venv/bin/pip install -r eval/requirements.txt
.venv/bin/python eval/prepare.py      # downloads about 850 MB into eval/data/
node eval/transcribe.mjs              # --model other.tzf --name other  to compare another model
.venv/bin/python eval/score.py
```

## The two test sets

- **read**: 176 clips of clear read speech by 22 speakers, from [SinhalaASR-Bench](https://huggingface.co/datasets/heymeowcat/SinhalaASR-Bench) (OpenSLR-52, CC BY-SA 4.0).
- **wild**: 65 clips of real YouTube speech from 6 videos, half of them with English words, from [SiWild](https://huggingface.co/datasets/shanaka95/SiWild) (CC BY 4.0). Its authors ask that nobody trains on it.

## Results on 2027-01-01

| Test | System | Words wrong (95% range) | Letters wrong | Words missed |
|---|---|---|---|---|
| read | TinyASR, beam 1 | 19.5% (16.4-23.1) | 6.3% | 2.2% |
| read | TinyASR, beam 4 | 19.2% (15.5-23.5) | 6.2% | 1.8% |
| read | [Whisper small, fine-tuned](https://huggingface.co/heymeowcat/whisper-small-sinhala) | 13.1% (10.9-15.7) | 2.7% | 1.6% |
| wild | TinyASR, beam 1 | 29.7% (26.5-35.5) | 15.3% | 7.9% |
| wild | TinyASR, beam 4 | 31.9% (27.2-37.0) | 19.1% | 13.8% |
| wild | [Whisper medium, fine-tuned](https://huggingface.co/SPEAK-ASR/whisper-si-exp-10-medium-all), greedy | 22.2% (15.3-28.5) | 9.4% | 4.0% |

- **The website uses beam 1.** A wider beam misses more real-world speech and gains nothing clear on read speech.
- **English is a major weak spot.** Letters wrong in `wild` are 19.8% for clips with English and 10.4% for Sinhala-only clips.
- **Word hints do nothing at beam 1**, because the greedy decoder never looks at them. With beam 4, giving each clip its own transcript as the hint cut words wrong from 31.9% to 20.1%. That is a best case, not something a user would see.
- `wild` is small and covers only 6 videos, so treat small differences as noise.
- **The fine-tuned Whisper medium is the candidate teacher** for writing training text. It is too big for the website. The `wild` references were made by correcting this model's own drafts, which may favour it slightly.
