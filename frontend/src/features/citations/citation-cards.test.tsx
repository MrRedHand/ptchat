import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Citation } from "@/entities/message/types";
import { CitationCards } from "./citation-cards";

const sources: Citation[] = [
  {
    source: "aima",
    title: "Esclarecimento: Direito de Residência",
    url: "https://aima.gov.pt/pt/noticias/asfn",
    last_crawl_date: "2026-09-11T22:00:00.000Z",
  },
  {
    source: "dre",
    title: "Lei n.º 23/2007",
    url: "https://diariodarepublica.pt/dr/detalhe/lei/23-2007-635814",
    last_crawl_date: "2026-09-11T22:00:00.000Z",
  },
];

describe("CitationCards", () => {
  it("renders compact source chips instead of full-width titles", () => {
    render(<CitationCards sources={sources} />);
    expect(screen.getByRole("link", { name: /AIMA/ })).toHaveAttribute(
      "href",
      "https://aima.gov.pt/pt/noticias/asfn",
    );
    expect(screen.getByRole("link", { name: /DRE/ })).toBeInTheDocument();
    expect(screen.queryByText("Esclarecimento: Direito de Residência")).not.toBeInTheDocument();
  });

  it("shows source, title, and crawl date in a tooltip on hover", async () => {
    const ui = userEvent.setup();
    render(<CitationCards sources={sources} />);
    await ui.hover(screen.getByRole("link", { name: /AIMA/ }));
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("AIMA");
    expect(tooltip).toHaveTextContent("Esclarecimento: Direito de Residência");
    expect(tooltip).toHaveTextContent(/crawled/i);
    expect(tooltip).toHaveTextContent("2026");
  });
});
