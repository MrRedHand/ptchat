CREATE TABLE aima (
    id BIGSERIAL PRIMARY KEY,
    title TEXT,
    url TEXT NOT NULL UNIQUE,
    path TEXT[] NOT NULL DEFAULT '{}',
    last_crawl_date TIMESTAMPTZ NOT NULL DEFAULT now(),
    content TEXT NOT NULL DEFAULT ''
);

CREATE TABLE vistos (
    id BIGSERIAL PRIMARY KEY,
    title TEXT,
    url TEXT NOT NULL UNIQUE,
    path TEXT[] NOT NULL DEFAULT '{}',
    last_crawl_date TIMESTAMPTZ NOT NULL DEFAULT now(),
    content TEXT NOT NULL DEFAULT ''
);

CREATE TABLE dre (
    id BIGSERIAL PRIMARY KEY,
    title TEXT,
    url TEXT NOT NULL UNIQUE,
    path TEXT[] NOT NULL DEFAULT '{}',
    last_crawl_date TIMESTAMPTZ NOT NULL DEFAULT now(),
    content TEXT NOT NULL DEFAULT ''
);
