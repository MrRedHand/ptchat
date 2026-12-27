export type GlossaryCard = {
  id: string;
  aliases: string;
  official: string;
  contrast: string;
};

export const GLOSSARY_CARDS: GlossaryCard[] = [
  {
    id: "remote_nomada",
    aliases:
      "B2B, D8, digital nomad, remote work for a foreign company, удалёнка на иностранную фирму, prestação de serviços para o estrangeiro",
    official:
      "nómada digital; atividade profissional prestada de forma remota; retribuição mínima mensal garantida; remunerações mínimas mensais garantidas",
    contrast: "cartão azul UE; atividade altamente qualificada",
  },
  {
    id: "ar_renewal_prazo",
    aliases:
      "ВНЖ продление, when will I hear back, когда ждать ответ after filing renewal, одобрение ВНЖ не пришло, что делать если до сих пор нет решения, still no approval, waiting too long for residence permit",
    official: "renovação autorização de residência; prazo de decisão; falta de decisão deferido",
    contrast: "concessão de autorização de residência; Prazos of national/Schengen visas",
  },
  {
    id: "prazo_counting",
    aliases: "календарные или рабочие, corridos or úteis, calendar vs working days",
    official: "prazo procedimental; dias úteis; Código do Procedimento Administrativo",
    contrast: "",
  },
  {
    id: "tech_visa",
    aliases: "Tech Visa, which companies can hire through Tech Visa",
    official: "tech visa; atividade altamente qualificada empresa certificada",
    contrast: "cartão azul UE; nómada digital",
  },
  {
    id: "startup_visa",
    aliases: "Startup Visa, start-up visa, immigrant entrepreneur visa",
    official: "startup visa; imigrantes empreendedores",
    contrast: "autorização de residência para investimento",
  },
  {
    id: "blue_card",
    aliases: "EU Blue Card, Blue Card, cartão azul",
    official: "cartão azul UE",
    contrast: "tech visa; atividade altamente qualificada",
  },
  {
    id: "independent_ar",
    aliases:
      "freelancer with Portuguese clients, independent work in Portugal, not remote for a foreign company",
    official: "atividade profissional independente",
    contrast: "nómada digital; atividade profissional subordinada",
  },
  {
    id: "family_in_pt",
    aliases: "partner already lives with me in Portugal, family already in Portugal",
    official: "reagrupamento familiar em território nacional",
    contrast: "reagrupamento familiar fora de território nacional",
  },
  {
    id: "graduate_work",
    aliases: "after I graduate stay to work, student to worker, finished my degree can I stay",
    official: "autorização de residência tendo beneficiado AR estudantes",
    contrast: "visto procura de trabalho",
  },
  {
    id: "airport_transit",
    aliases: "changing planes, airport transit visa, layover in Lisbon",
    official: "visto escala aeroportuária",
    contrast: "",
  },
  {
    id: "ukraine_tp",
    aliases: "temporary protection Ukraine, защита для украинцев в Португалии",
    official: "proteção temporária",
    contrast: "",
  },
  {
    id: "aima_fees",
    aliases: "AIMA fees, how much does AIMA charge, residence permit fees",
    official: "tabela de taxas AIMA; emolumentos autorização de residência",
    contrast: "",
  },
  {
    id: "rmmg_amount",
    aliases:
      "в цифрах, сколько это в евро, how much is that, in numbers, in figures, current minimum wage amount, какая зарплата, what salary do I need, какая зарплата мне требуется",
    official: "retribuição mínima mensal garantida; meios de subsistência",
    contrast: "meios de subsistência Schengen curta duração",
  },
];

export function formatGlossaryForPrompt(): string {
  return GLOSSARY_CARDS.map((card) => {
    const contrast = card.contrast ? `\n  Do not mix with: ${card.contrast}` : "";
    return `- Aliases: ${card.aliases}\n  Official (use in the query): ${card.official}${contrast}`;
  }).join("\n");
}
