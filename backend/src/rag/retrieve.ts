import type pg from "pg";
import type { Config } from "../config.js";
import type { ChunkHit, SourceName } from "../types.js";

export type SearchPort = {
  search(vector: number[], query?: string): Promise<ChunkHit[]>;
};

const SOURCES: SourceName[] = ["aima", "vistos", "dre"];

type ChunkRow = {
  source: SourceName;
  title: string | null;
  url: string;
  last_crawl_date: Date;
  content: string;
  score: number;
};

const SEARCH_SQL = `
SELECT source, title, url, last_crawl_date, content, embedding <=> $1::vector AS score
FROM chunks
WHERE source = $2
  AND embedding_model = $3
  AND (embedding <=> $1::vector) <= $4
ORDER BY embedding <=> $1::vector
LIMIT $5
`;

const CONSOLIDADA_23_2007 = /\/lei\/23-2007-635814/i;
const ALTERACAO_23_2007_TITLE = /alteração à Lei n\.º\s*23\/2007/i;
const ALTERACAO_63_2015 = /\/lei\/63-2015-/i;
const RENOVACAO_DECISAO =
  /pedido de renovação de autorização de residência deve ser decidido/i;
const TACIT_DEFERIDO = /entende-se como deferido/i;

function isLei232007Amendment(hit: ChunkHit): boolean {
  return ALTERACAO_63_2015.test(hit.url) || ALTERACAO_23_2007_TITLE.test(hit.title ?? "");
}

function hasRenewalDecisionText(content: string): boolean {
  return RENOVACAO_DECISAO.test(content) || TACIT_DEFERIDO.test(content);
}

export function consolidadaHasRenewalDecision(hits: ChunkHit[]): boolean {
  return hits.some((hit) => CONSOLIDADA_23_2007.test(hit.url) && hasRenewalDecisionText(hit.content));
}

const CONSOLIDADA_CHUNKS_SQL = `
SELECT source, title, url, last_crawl_date, content, embedding <=> $1::vector AS score
FROM chunks
WHERE url LIKE '%/lei/23-2007-635814%'
  AND embedding_model = $2
ORDER BY embedding <=> $1::vector
LIMIT $3
`;

export function needsLei232007Hydration(hits: ChunkHit[]): boolean {
  const hasAmendment = hits.some(isLei232007Amendment);
  return hasAmendment && !consolidadaHasRenewalDecision(hits);
}

export function preferConsolidadaLei232007(hits: ChunkHit[]): ChunkHit[] {
  const hasConsolidada = hits.some((hit) => CONSOLIDADA_23_2007.test(hit.url));
  if (!hasConsolidada) {
    return hits;
  }
  const consolidadaCoversPrazo = consolidadaHasRenewalDecision(hits);
  return hits.filter((hit) => {
    if (!isLei232007Amendment(hit)) {
      return true;
    }
    if (!consolidadaCoversPrazo && hasRenewalDecisionText(hit.content)) {
      return true;
    }
    return false;
  });
}

const MEIOS_NACIONAIS =
  /vistos\.mne\.gov\.pt\/.+\/vistos-nacionais\/documentacao-instrutoria\/meios-de-subsistencia/i;
const RMMG_NAME = /retribuição mínima mensal garantida/i;
const INCOME_QUERY = /remunera|meios de subsist|n[oó]mada|retribui[cç][aã]o m[ií]nima/i;
const HAS_AMOUNT = /\d[\d.\s]*€|\b\d{3,}\b/;

const MEIOS_RMMG_SQL = `
SELECT source, title, url, last_crawl_date, content, embedding <=> $1::vector AS score
FROM chunks
WHERE source = 'vistos'
  AND embedding_model = $2
  AND url LIKE '%/vistos-nacionais/documentacao-instrutoria/meios-de-subsistencia%'
  AND content ILIKE '%retribuição mínima mensal garantida%'
ORDER BY embedding <=> $1::vector
LIMIT $3
`;

export function hitsHaveRmmgEuro(hits: ChunkHit[]): boolean {
  return hits.some(
    (hit) => MEIOS_NACIONAIS.test(hit.url) && RMMG_NAME.test(hit.content) && HAS_AMOUNT.test(hit.content),
  );
}

export function needsMeiosRmmgHydration(hits: ChunkHit[], query?: string): boolean {
  if (!query || !INCOME_QUERY.test(query)) {
    return false;
  }
  return !hitsHaveRmmgEuro(hits);
}

export function mergePinnedHits(pinned: ChunkHit[], hits: ChunkHit[]): ChunkHit[] {
  const seen = new Set<string>();
  const merged: ChunkHit[] = [];
  for (const hit of [...pinned, ...hits]) {
    const key = `${hit.url}::${hit.content.slice(0, 120)}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(hit);
  }
  return preferConsolidadaLei232007(merged);
}

export function applyScoreThreshold(hits: ChunkHit[], threshold: number): ChunkHit[] {
  return hits.filter((hit) => hit.score <= threshold);
}

function mapRows(rows: ChunkRow[]): ChunkHit[] {
  return rows.map((row) => ({
    source: row.source,
    title: row.title,
    url: row.url,
    last_crawl_date: row.last_crawl_date.toISOString(),
    content: row.content,
    score: Number(row.score),
  }));
}

export function createSearchPort(
  pool: pg.Pool,
  opts: Pick<Config, "topK" | "similarityThreshold" | "embeddingModel">,
): SearchPort {
  const { topK, similarityThreshold, embeddingModel } = opts;

  async function searchSource(literal: string, name: SourceName, k: number) {
    const { rows } = await pool.query<ChunkRow>(SEARCH_SQL, [
      literal,
      name,
      embeddingModel,
      similarityThreshold,
      k,
    ]);
    return mapRows(rows);
  }

  async function hydrateLei232007(literal: string, hits: ChunkHit[]) {
    if (!needsLei232007Hydration(hits)) {
      return preferConsolidadaLei232007(hits);
    }
    const { rows } = await pool.query<ChunkRow>(CONSOLIDADA_CHUNKS_SQL, [literal, embeddingModel, 3]);
    return mergePinnedHits(mapRows(rows), hits);
  }

  async function hydrateMeiosRmmg(literal: string, hits: ChunkHit[], query?: string) {
    if (!needsMeiosRmmgHydration(hits, query)) {
      return hits;
    }
    const { rows } = await pool.query<ChunkRow>(MEIOS_RMMG_SQL, [literal, embeddingModel, 2]);
    return mergePinnedHits(mapRows(rows), hits);
  }

  return {
    async search(vector, query) {
      const literal = `[${vector.join(",")}]`;
      const base = (
        await Promise.all(SOURCES.map((name) => searchSource(literal, name, topK)))
      )
        .flat()
        .sort((a, b) => a.score - b.score);
      const afterLei = await hydrateLei232007(literal, base);
      return hydrateMeiosRmmg(literal, afterLei, query);
    },
  };
}

export function uniqueCitations(hits: ChunkHit[]) {
  const seen = new Set<string>();
  const citations = [];
  for (const hit of hits) {
    if (seen.has(hit.url)) {
      continue;
    }
    seen.add(hit.url);
    citations.push({
      source: hit.source,
      title: hit.title,
      url: hit.url,
      last_crawl_date: hit.last_crawl_date,
    });
  }
  return citations;
}
