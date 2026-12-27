import { describe, expect, it } from "vitest";
import {
  applyScoreThreshold,
  mergePinnedHits,
  needsLei232007Hydration,
  needsMeiosRmmgHydration,
  preferConsolidadaLei232007,
} from "../src/rag/retrieve.js";
import type { ChunkHit } from "../src/types.js";

function hit(partial: Partial<ChunkHit> & Pick<ChunkHit, "url" | "source">): ChunkHit {
  return {
    title: null,
    last_crawl_date: "2026-09-11T22:00:00.000Z",
    content: "x",
    score: 0.1,
    ...partial,
  };
}

describe("preferConsolidadaLei232007", () => {
  it("drops alteração / 63-2015 hits when consolidada already has the renewal decision", () => {
    const consolidada = hit({
      source: "dre",
      title: "Lei n.º 23/2007",
      url: "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814",
      content:
        "Artigo 82.º O pedido de renovação de autorização de residência deve ser decidido no prazo de 60 dias. Na falta de decisão o pedido entende-se como deferido.",
    });
    const amendment = hit({
      source: "dre",
      title: "Lei n.º 63/2015 - Diário da República n.º 125/2015",
      url: "https://diariodarepublica.pt/dr/detalhe/lei/63-2015-67637970",
      content: "O pedido de renovação de autorização de residência deve ser decidido no prazo de 60 dias.",
    });
    const titled = hit({
      source: "dre",
      title: "Terceira alteração à Lei n.º 23/2007, de 4 de julho",
      url: "https://diariodarepublica.pt/dr/detalhe/lei/18-2022-200268064",
    });
    const kept = preferConsolidadaLei232007([amendment, consolidada, titled]);
    expect(kept.map((item) => item.url)).toEqual([consolidada.url]);
  });

  it("keeps a 63/2015 prazo chunk when consolidada hits lack the renewal decision", () => {
    const consolidada = hit({
      source: "dre",
      title: "Lei n.º 23/2007",
      url: "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814",
      content: "Artigo 88.º Autorização de residência para exercício de actividade profissional subordinada",
    });
    const amendment = hit({
      source: "dre",
      title: "Lei n.º 63/2015",
      url: "https://diariodarepublica.pt/dr/detalhe/lei/63-2015-67637970",
      content: "O pedido de renovação de autorização de residência deve ser decidido no prazo de 60 dias.",
    });
    const kept = preferConsolidadaLei232007([amendment, consolidada]);
    expect(kept.map((item) => item.url)).toEqual([amendment.url, consolidada.url]);
    expect(needsLei232007Hydration([amendment, consolidada])).toBe(true);
  });

  it("keeps amendment hits when consolidada is absent", () => {
    const amendment = hit({
      source: "dre",
      title: "Lei n.º 63/2015",
      url: "https://diariodarepublica.pt/dr/detalhe/lei/63-2015-67637970",
    });
    expect(preferConsolidadaLei232007([amendment])).toEqual([amendment]);
    expect(needsLei232007Hydration([amendment])).toBe(true);
  });

  it("dedupes hydrated consolidada chunks ahead of weaker hits", () => {
    const art82 = hit({
      source: "dre",
      url: "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814",
      content: "Artigo 82.º n.º 6 60 dias",
    });
    const other = hit({
      source: "dre",
      url: "https://diariodarepublica.pt/dr/detalhe/decreto-regulamentar/4-2022-201699171",
      content: "other",
    });
    expect(mergePinnedHits([art82], [other, art82]).map((item) => item.content)).toEqual([
      art82.content,
      other.content,
    ]);
  });
});

describe("needsMeiosRmmgHydration", () => {
  const meiosUrl =
    "https://vistos.mne.gov.pt/pt/vistos-nacionais/documentacao-instrutoria/meios-de-subsistencia";
  const nomadQuery =
    "nómada digital atividade profissional prestada de forma remota retribuição mínima mensal garantida remunerações mínimas visto residência";

  it("hydrates when a nomad/income query lacks the RMMG euro chunk", () => {
    const docs = hit({
      source: "vistos",
      url: "https://vistos.mne.gov.pt/pt/vistos-nacionais/documentacao-instrutoria/residencia",
      content: "Trabalho remoto documentos",
    });
    expect(needsMeiosRmmgHydration([docs], nomadQuery)).toBe(true);
  });

  it("skips when the vistos nacionais meios chunk already has RMMG and an amount", () => {
    const euro = hit({
      source: "vistos",
      url: meiosUrl,
      content: "A retribuição mínima mensal garantida que, em 2026, é de 920€",
    });
    expect(needsMeiosRmmgHydration([euro], nomadQuery)).toBe(false);
  });

  it("skips when there is no income query", () => {
    expect(needsMeiosRmmgHydration([], undefined)).toBe(false);
    expect(needsMeiosRmmgHydration([], "prazo de decisão renovação")).toBe(false);
  });
});

describe("applyScoreThreshold", () => {
  it("keeps only hits at or below the cosine distance cap", () => {
    const close = hit({ source: "aima", url: "https://aima.gov.pt/a", score: 0.2 });
    const far = hit({ source: "aima", url: "https://aima.gov.pt/b", score: 0.9 });
    expect(applyScoreThreshold([close, far], 0.75)).toEqual([close]);
  });
});
