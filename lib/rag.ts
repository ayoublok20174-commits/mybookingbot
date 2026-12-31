/**
 * Per-store RAG knowledge base. Retrieval is ALWAYS scoped by storeId.
 * Embeddings (Gemini) + cosine when available; keyword/BM25-ish scoring
 * otherwise — so demo mode answers from the KB with zero API keys.
 */
import { eq, and } from 'drizzle-orm';
import { schema, type DB } from './db';
import { chunkText, tokenize, cosine, uid, nowISO, parseJson } from './util';
import { getAIProvider, type AIProvider } from './ai/provider';

export { chunkText };

export interface RetrievedChunk { id: string; docId: string; content: string; score: number }

/** (Re)chunk + embed + store a document's content. Returns chunk count. */
export async function indexDocument(
  db: DB, storeId: string, docId: string, content: string, provider?: AIProvider,
): Promise<number> {
  await db.delete(schema.kbChunks).where(and(eq(schema.kbChunks.storeId, storeId), eq(schema.kbChunks.docId, docId)));
  const chunks = chunkText(content);
  const ai = provider ?? (await getAIProvider());
  for (let i = 0; i < chunks.length; i++) {
    let embeddingJson = '';
    if (ai.name !== 'demo') {
      const r = await ai.embed(chunks[i], 'RETRIEVAL_DOCUMENT').catch(() => ({ ok: false } as const));
      if (r.ok && r.embedding) embeddingJson = JSON.stringify(r.embedding);
    }
    await db.insert(schema.kbChunks).values({
      id: uid(), storeId, docId, chunkIndex: i, content: chunks[i], embeddingJson, createdAt: nowISO(),
    });
  }
  return chunks.length;
}

/** Top-k chunks for THIS store only, score normalized to 0..1.
 * Hybrid: embedding cosine (cross-language) merged with keyword score
 * (exact facts/names). Previously, if ANY chunk had an embedding,
 * unembedded chunks scored 0 and vanished — docs taught before a key
 * was added became invisible. Now every chunk gets max(emb, keyword). */
export async function retrieve(
  db: DB, storeId: string, query: string, topK = 4, provider?: AIProvider,
): Promise<RetrievedChunk[]> {
  const rows = await db.select().from(schema.kbChunks).where(eq(schema.kbChunks.storeId, storeId));
  if (!rows.length || !query.trim()) return [];
  const ai = provider ?? (await getAIProvider());
  // Keyword scores for every chunk.
  const qTokens = [...new Set(tokenize(query))];
  const docTokens = rows.map((r) => tokenize(r.content));
  const df = new Map<string, number>();
  for (const toks of docTokens) for (const t of new Set(toks)) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log(1 + rows.length / (1 + (df.get(t) ?? 0))) + 0.1;
  const qWeight = qTokens.reduce((sum, t) => sum + idf(t), 0) || 1;
  const keywordScore = rows.map((r, i) => {
    const counts = new Map<string, number>();
    for (const t of docTokens[i]) counts.set(t, (counts.get(t) ?? 0) + 1);
    let score = 0;
    for (const t of qTokens) {
      const tf = counts.get(t) ?? 0;
      if (tf) score += idf(t) * (tf / (tf + 1.2));
    }
    if (query.trim().length > 8 && r.content.toLowerCase().includes(query.trim().toLowerCase())) score += qWeight * 0.5;
    return Math.min(1, score / qWeight);
  });
  // Embedding scores where available.
  let embScore = rows.map(() => 0);
  if (rows.some((r) => r.embeddingJson) && ai.name !== 'demo') {
    const q = await ai.embed(query, 'RETRIEVAL_QUERY').catch(() => ({ ok: false } as const));
    if (q.ok && q.embedding) {
      embScore = rows.map((r) => (r.embeddingJson
        ? Math.max(0, cosine(q.embedding!, parseJson<number[]>(r.embeddingJson, []))) : 0));
    }
  }
  return rows
    .map((r, i) => ({ id: r.id, docId: r.docId, content: r.content, score: Math.max(embScore[i], keywordScore[i]) }))
    .filter((r) => r.score > 0.05)
    .sort((a, b) => b.score - a.score).slice(0, topK);
}
