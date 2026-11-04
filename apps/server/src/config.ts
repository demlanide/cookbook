import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Server settings from the environment. ANTHROPIC_API_KEY is read by the SDK itself. */
export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** Cheapest current Claude model; recipe extraction is a simple, well-specified task. */
  extractModel: process.env.LADLE_EXTRACT_MODEL ?? 'claude-haiku-5-5',
  whisperModel: process.env.LADLE_WHISPER_MODEL ?? path.join(root, 'models', 'ggml-base.bin'),
  /** Longer videos are rarely single recipes and cost more to read. */
  maxVideoSeconds: Number(process.env.LADLE_MAX_VIDEO_SECONDS ?? 600),
};
