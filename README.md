# Sinhala Speech to Text

Turn spoken Sinhala into text, free, in your browser. Speak or upload a recording,
model runs on your own device locally with WebAssembly.

## Features

- Live text while you speak
- Audio and video uploads (MP3, M4A, WAV, OGG, MP4, anything your browser can play)
- Editable text. Click a word to hear that moment
- Copy, or save as `.txt`
- English and Sinhala interface, light and dark mode

The first use downloads a 41 MB model. After that it comes from the browser cache.

## Run it

Needs Node 20.11 or newer. No install, no build.

```bash
npm run dev
```

Open http://localhost:3000. Other static servers will work, but only on one thread, because WebAssembly threads need the headers set in `vercel.json`.

## Accuracy

| Test | Words wrong | Letters wrong |
|---|---|---|
| Clear read speech | 19.5% | 6.3% |
| YouTube speech | 29.7% | 15.3% |

Speaking clearly and close to the microphone helps a lot. English words mixed into Sinhala are often wrong. The test and the full results are in [eval](eval/README.md).

## Code

```
public/app.js       page logic
public/engine.js    model download, microphone, file decoding
public/engine/      TinyASR WebAssembly and its workers
public/config.js    which model to load
public/strings.js   interface text in both languages
eval/               accuracy test
```

To use another TinyASR model, change `public/config.js`. Corrections to the Sinhala wording in `public/strings.js` are very welcome.

## Credits

- [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) by Telegram, the speech model (Apache 2.0)
- [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr), the engine. `public/engine/*.wasm` are its unmodified builds from commit `388ffb2`, and the workers are adapted from its demo (Apache 2.0)
- [Inter](https://github.com/rsms/inter) and [Noto Sans Sinhala](https://github.com/notofonts/sinhala) (SIL Open Font License)

## Licence

[Apache 2.0](LICENSE)
