const REVISION = "d65e22a246e70f607b2f0c8d80a8c15d7b58580a";
const BASE = `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${REVISION}/models/`;

export const LANG = "si";
export const FILES = {
  speech: { url: BASE + "gu-bn-pa-si-or-as.tzf.gz", bytes: 38290793 },
  vad: { url: BASE + "silero_vad.onnx.gz", bytes: 1936861 },
  paragraphs: { url: BASE + "tinypar.tpar.gz", bytes: 714826 },
};
