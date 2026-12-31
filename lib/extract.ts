/**
 * Document text extraction for KB uploads + customer PDFs.
 *  - TXT: UTF-8 decode.  DOCX: mammoth (dynamic import).
 *  - PDF: Gemini document input when a key exists; otherwise a naive
 *    text-stream fallback (uncompressed (...) Tj strings only).
 *    LIMIT: compressed/object-stream PDFs yield little/no text without
 *    Gemini — the doc is then stored with status 'error' so the owner
 *    can paste the text instead. No fake success.
 */
import { base64ToBytes } from './util';
import { getAIProvider } from './ai/provider';
import type { SiyolaEnv } from './env';

export type SourceType = 'paste' | 'pdf' | 'docx' | 'txt';
export function sourceTypeFor(fileName = '', mimeType = ''): SourceType {
  const n = fileName.toLowerCase();
  if (n.endsWith('.pdf') || mimeType.includes('pdf')) return 'pdf';
  if (n.endsWith('.docx') || mimeType.includes('wordprocessingml')) return 'docx';
  return 'txt';
}

export async function extractText(input: {
  base64: string; mimeType?: string; fileName?: string; env?: SiyolaEnv;
}): Promise<{ ok: boolean; text: string; sourceType: SourceType; error?: string }> {
  const sourceType = sourceTypeFor(input.fileName, input.mimeType);
  const bytes = base64ToBytes(input.base64);
  try {
    if (sourceType === 'txt') {
      return { ok: true, text: new TextDecoder().decode(bytes), sourceType };
    }
    if (sourceType === 'docx') {
      const mammoth = await import('mammoth');
      const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const result = await mammoth.extractRawText({ arrayBuffer });
      return { ok: !!result.value.trim(), text: result.value, sourceType, error: result.value.trim() ? undefined : 'empty docx' };
    }
    // PDF
    const ai = await getAIProvider(input.env);
    if (ai.name !== 'demo') {
      const r = await ai.extractDocument(input.base64, 'application/pdf');
      if (r.ok && r.text?.trim()) return { ok: true, text: r.text, sourceType };
    }
    const naive = naivePdfText(bytes);
    return naive.trim().length >= 20
      ? { ok: true, text: naive, sourceType }
      : { ok: false, text: naive, sourceType, error: 'Could not extract PDF text (add GEMINI_API_KEY or paste the text).' };
  } catch (e) {
    return { ok: false, text: '', sourceType, error: e instanceof Error ? e.message : 'extraction failed' };
  }
}

/** Best-effort: pull literal strings from PDF content streams. */
function naivePdfText(bytes: Uint8Array): string {
  const raw = new TextDecoder('latin1').decode(bytes);
  const out: string[] = [];
  const re = /\(((?:\\.|[^()\\])*)\)\s*(?:Tj|'|")/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    out.push(m[1].replace(/\\([()\\])/g, '$1').replace(/\\n/g, '\n'));
  }
  // TJ arrays: [(Hel) 20 (lo)] TJ
  const re2 = /\[((?:\((?:\\.|[^()\\])*\)|[-\d.\s])+)\]\s*TJ/g;
  while ((m = re2.exec(raw))) {
    const parts = [...m[1].matchAll(/\((?:\\.|[^()\\])*\)/g)].map((p) => p[0].slice(1, -1));
    if (parts.length) out.push(parts.join(''));
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
