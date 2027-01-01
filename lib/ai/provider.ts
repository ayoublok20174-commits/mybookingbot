/**
 * AI provider abstraction (Vercel-AI-SDK-style interface, plain REST under the
 * hood so it runs on Cloudflare Workers with no Node-only SDKs).
 *  - GeminiProvider: generateContent (text/image/document), gemini-embedding-001.
 *    With a Gemini key the bot replies in the customer's EXACT language and
 *    dialect — any language, no hardcoded list (see LANGUAGE_RULE below).
 *  - OpenAI: Whisper transcription + TTS, and chat as a text fallback when
 *    only an OpenAI key is present (same language-mirroring rule).
 *  - DemoProvider: deterministic, key-free fallbacks so the whole product
 *    works in demo mode. Embeddings return null → keyword RAG is used.
 * Every method resolves with {ok:false,...} instead of throwing.
 */
import { getEnv, type SiyolaEnv } from '../env';
import { base64ToBytes, bytesToBase64 } from '../util';

export type ImageCategory = 'product' | 'receipt' | 'damaged' | 'other';
export interface AIProvider {
  name: string;
  generateText(prompt: string, opts?: { system?: string; temperature?: number; raw?: boolean; maxTokens?: number }): Promise<{ ok: boolean; text?: string; error?: string }>;
  classifyImage(base64: string, mimeType: string): Promise<{ ok: boolean; category: ImageCategory; description: string; ocrText?: string }>;
  extractDocument(base64: string, mimeType: string): Promise<{ ok: boolean; text?: string; error?: string }>;
  embed(text: string, taskType?: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'): Promise<{ ok: boolean; embedding?: number[] }>;
  transcribe(audioBase64: string, mimeType: string): Promise<{ ok: boolean; text?: string; demo?: boolean }>;
  synthesizeSpeech(text: string): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string }>;
}

const str = (env: SiyolaEnv, k: string) => (typeof env[k] === 'string' && env[k] ? (env[k] as string) : undefined);

/**
 * The one language rule for every generated customer-facing reply: detect
 * and mirror the customer's exact language AND dialect (e.g. Moroccan
 * Darija vs Gulf Arabic vs Modern Standard Arabic, Mexican vs Spain
 * Spanish, Brazilian vs European Portuguese). No language is special-cased
 * or excluded; never mix two languages in one reply.
 */
export const LANGUAGE_RULE =
  'LANGUAGE RULE (most important): Always reply in the exact same language and dialect ' +
  'the customer used in their latest message — any language in the world, including regional ' +
  'dialects and informal/chat spelling. Detect it from the customer message itself; a language ' +
  'tag in the prompt is only a hint. Never mix two languages in one reply, never translate the ' +
  'reply into another language, and do not switch languages unless the customer does. ' +
  'Keep names, numbers, prices, dates and times exactly as given.';

export class DemoProvider implements AIProvider {
  name = 'demo';
  async generateText(prompt: string) {
    // Extractive: if the prompt carries a CONTEXT block, answer with its
    // most relevant-looking first sentences rather than inventing facts.
    const m = prompt.match(/CONTEXT:\n([\s\S]*?)(?:\nQUESTION:|$)/);
    if (m) {
      const sentences = m[1].replace(/\s+/g, ' ').split(/(?<=[.!؟])\s+/).filter(Boolean);
      return { ok: true, text: sentences.slice(0, 3).join(' ') };
    }
    return { ok: true, text: '' };
  }
  async classifyImage(_b64: string, _mime: string) {
    // No vision model in demo mode: keyword hints are applied by the caller
    // from the caption/file name; here we honestly report "other".
    return { ok: true, category: 'other' as ImageCategory, description: 'Demo mode: image classification needs a GEMINI_API_KEY.' };
  }
  async extractDocument() { return { ok: false, error: 'demo: no document model' }; }
  async embed() { return { ok: false }; }
  async transcribe() { return { ok: true, demo: true, text: '[demo voice note — add OPENAI_API_KEY or GEMINI_API_KEY for real transcription]' }; }
  async synthesizeSpeech() { return { ok: false }; }
}

export class GeminiProvider implements AIProvider {
  name = 'gemini';
  private demo = new DemoProvider();
  constructor(private env: SiyolaEnv) {}
  private get key() { return str(this.env, 'GEMINI_API_KEY'); }
  // NOTE: gemini-2.0-flash shut down 2026-06-01 and text-embedding-004 on
  // 2026-01-14 (Google deprecations). Defaults below are their named
  // replacements; generate()/embed() also fall back across models on
  // 404/400 so a future retirement degrades gracefully instead of silently.
  private get model() { return str(this.env, 'GEMINI_MODEL') || 'gemini-3.5-flash-lite'; }
  private get embedModel() { return str(this.env, 'GEMINI_EMBED_MODEL') || 'gemini-embedding-001'; }
  private get openaiKey() { return str(this.env, 'OPENAI_API_KEY'); }

  private async generate(parts: unknown[], system?: string, maxTokens = 1024): Promise<string | null> {
    if (!this.key) return null;
    const models = [...new Set([this.model, 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'])];
    for (const model of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
            body: JSON.stringify({
              ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
              contents: [{ role: 'user', parts }],
              generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens },
            }),
          });
        if (!res.ok) {
          console.error('[gemini]', model, res.status);
          // Retired/unknown model -> try next; bad key/quota fails everywhere.
          if (res.status === 404 || res.status === 400) continue;
          return null;
        }
        const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') || null;
        if (text) return text;
      } catch (e) { console.error('[gemini]', model, e); return null; }
    }
    return null;
  }

  async generateText(prompt: string, opts?: { system?: string; raw?: boolean; maxTokens?: number }) {
    // raw = internal tasks (e.g. translating canned strings) where the
    // prompt itself names the target language; skip the mirroring rule.
    const system = [opts?.system, opts?.raw ? '' : LANGUAGE_RULE].filter(Boolean).join('\n');
    if (this.key) {
      const text = await this.generate([{ text: prompt }], system, opts?.maxTokens ?? 1024);
      if (text) return { ok: true, text };
    }
    if (this.openaiKey) {
      // OpenAI-only setups still get real any-language generation.
      try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { authorization: `Bearer ${this.openaiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: str(this.env, 'OPENAI_MODEL') || 'gpt-4o-mini',
            temperature: 0.3, max_tokens: opts?.maxTokens ?? 1024,
            messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
          }),
        });
        if (res.ok) {
          const d = (await res.json()) as { choices?: { message?: { content?: string } }[] };
          const text = d.choices?.[0]?.message?.content?.trim();
          if (text) return { ok: true, text };
        } else console.error('[openai chat]', res.status);
      } catch (e) { console.error('[openai chat]', e); }
    }
    // A configured key that fails must NOT silently become extractive
    // demo text (that hid a retired model + wrong-language answers).
    // Callers treat ok:false as "check with the store" + handoff.
    if (this.key || this.openaiKey) return { ok: false, error: 'ai_provider_failed' };
    return this.demo.generateText(prompt);
  }

  async classifyImage(base64: string, mimeType: string) {
    const raw = await this.generate([
      { text: 'Classify this customer image for a store. Reply ONLY with JSON: {"category":"product|receipt|damaged|other","description":"short description","ocrText":"all readable text, empty if none"}' },
      { inlineData: { mimeType, data: base64 } },
    ]);
    if (!raw) return this.demo.classifyImage(base64, mimeType);
    try {
      const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
      const category: ImageCategory = ['product', 'receipt', 'damaged', 'other'].includes(parsed.category) ? parsed.category : 'other';
      return { ok: true, category, description: String(parsed.description ?? ''), ocrText: String(parsed.ocrText ?? '') };
    } catch { return { ok: true, category: 'other' as ImageCategory, description: raw.slice(0, 300) }; }
  }

  async extractDocument(base64: string, mimeType: string) {
    const text = await this.generate([
      { text: 'Extract ALL readable text from this document verbatim. No commentary.' },
      { inlineData: { mimeType, data: base64 } },
    ], undefined, 8192);
    return text ? { ok: true, text } : { ok: false, error: 'gemini extraction failed' };
  }

  async embed(text: string, taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT') {
    if (!this.key) return { ok: false };
    for (const model of [...new Set([this.embedModel, 'gemini-embedding-001', 'gemini-embedding-2'])]) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent`,
          { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key },
            body: JSON.stringify({
              content: { parts: [{ text: text.slice(0, 8000) }] },
              outputDimensionality: 768,
              ...(model === 'gemini-embedding-2' ? {} : { taskType }),
            }) });
        if (!res.ok) {
          console.error('[gemini embed]', model, res.status);
          if (res.status === 404 || res.status === 400) continue;
          return { ok: false };
        }
        const data = (await res.json()) as { embedding?: { values?: number[] } };
        if (data.embedding?.values) return { ok: true, embedding: data.embedding.values };
      } catch (e) { console.error('[gemini embed]', model, e); return { ok: false }; }
    }
    return { ok: false };
  }

  async transcribe(audioBase64: string, mimeType: string) {
    // Prefer OpenAI Whisper when keyed; else Gemini audio input; else demo.
    if (this.openaiKey) {
      try {
        const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp3') || mimeType.includes('mpeg') ? 'mp3' : mimeType.includes('wav') ? 'wav' : 'webm';
        const form = new FormData();
        form.append('file', new Blob([base64ToBytes(audioBase64) as BlobPart], { type: mimeType }), `audio.${ext}`);
        form.append('model', str(this.env, 'WHISPER_MODEL') || 'whisper-1');
        const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
          method: 'POST', headers: { authorization: `Bearer ${this.openaiKey}` }, body: form,
        });
        if (res.ok) { const d = (await res.json()) as { text?: string }; if (d.text) return { ok: true, text: d.text }; }
      } catch (e) { console.error('[whisper]', e); }
    }
    const text = await this.generate([
      { text: 'Transcribe this voice note verbatim in its original language/dialect. Reply with the transcript only.' },
      { inlineData: { mimeType, data: audioBase64 } },
    ]);
    return text ? { ok: true, text } : this.demo.transcribe();
  }

  async synthesizeSpeech(text: string) {
    if (!this.openaiKey) return { ok: false };
    try {
      const res = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: { authorization: `Bearer ${this.openaiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'tts-1', voice: 'alloy', input: text.slice(0, 1000) }),
      });
      if (!res.ok) return { ok: false };
      return { ok: true, audioBase64: bytesToBase64(new Uint8Array(await res.arrayBuffer())), mimeType: 'audio/mpeg' };
    } catch { return { ok: false }; }
  }
}

/** Pick a provider from available keys. Pass env to avoid re-reading. */
export async function getAIProvider(env?: SiyolaEnv): Promise<AIProvider> {
  const e = env ?? (await getEnv());
  return str(e, 'GEMINI_API_KEY') || str(e, 'OPENAI_API_KEY') ? new GeminiProvider(e) : new DemoProvider();
}
