import { Tooltip } from "@base-ui/react/tooltip";
import type { Citation, SourceName } from "@/entities/message/types";
import styles from "./citations.module.scss";

const SOURCE_LABEL: Record<SourceName, string> = {
  aima: "AIMA",
  dre: "DRE",
  vistos: "Vistos",
};

function formatCrawlDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

export function CitationCards({ sources }: { sources: Citation[] }) {
  if (!sources.length) {
    return null;
  }
  return (
    <Tooltip.Provider>
      <ul className={styles.list}>
        {sources.map((source) => {
          const label = SOURCE_LABEL[source.source];
          const title = source.title || source.url;
          return (
            <li key={source.url}>
              <Tooltip.Root>
                <Tooltip.Trigger
                  delay={200}
                  closeDelay={80}
                  render={
                    <a
                      className={`${styles.chip} ${styles[source.source]}`}
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`${label}: ${title}`}
                    />
                  }
                >
                  {label}
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Positioner side="top" sideOffset={8}>
                    <Tooltip.Popup className={styles.tooltip} role="tooltip">
                      <p className={styles.tooltipSource}>{label}</p>
                      <p className={styles.tooltipTitle}>{title}</p>
                      <p className={styles.tooltipDate}>Crawled {formatCrawlDate(source.last_crawl_date)}</p>
                    </Tooltip.Popup>
                  </Tooltip.Positioner>
                </Tooltip.Portal>
              </Tooltip.Root>
            </li>
          );
        })}
      </ul>
    </Tooltip.Provider>
  );
}
