import { describe, expect, it } from "vitest";
import { formatGlossaryForPrompt } from "../src/rag/glossary.js";

describe("formatGlossaryForPrompt", () => {
  it("maps B2B/D8 slang to nómada names without baking thresholds", () => {
    const text = formatGlossaryForPrompt();
    expect(text).toMatch(/D8/);
    expect(text).toMatch(/nómada digital/);
    expect(text).toMatch(/remunerações mínimas mensais garantidas/);
    expect(text).toMatch(/renovação autorização de residência/);
    expect(text).toMatch(/falta de decisão deferido/);
    expect(text).not.toMatch(/formulário de contacto AIMA/);
    expect(text).toMatch(/Tech Visa/);
    expect(text).toMatch(/cartão azul/);
    expect(text).toMatch(/independente/);
    expect(text).toMatch(/escala aeroportuária/);
    expect(text).toMatch(/proteção temporária/);
    expect(text).toMatch(/retribuição mínima mensal garantida/);
    expect(text).toMatch(/какая зарплата/);
    expect(text).not.toMatch(/60 dias/);
    expect(text).not.toMatch(/quatro remunerações/);
    expect(text).not.toMatch(/artigo 82/);
    expect(text).not.toMatch(/920/);
    expect(text).not.toMatch(/3680/);
  });
});
