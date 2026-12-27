import pg from "pg";

const { Pool } = pg;

export type AppPools = {
  app: pg.Pool;
  vector: pg.Pool | undefined;
};

function poolOptions(connectionString: string, statementTimeoutMs: number): pg.PoolConfig {
  return {
    connectionString,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    options: `-c statement_timeout=${statementTimeoutMs}`,
  };
}

export function createAppPool(databaseUrl: string, statementTimeoutMs = 15_000): pg.Pool {
  return new Pool(poolOptions(databaseUrl, statementTimeoutMs));
}

export function createVectorPool(
  vectorDatabaseUrl: string,
  statementTimeoutMs = 15_000,
): pg.Pool | undefined {
  if (!vectorDatabaseUrl) {
    return undefined;
  }
  return new Pool(poolOptions(vectorDatabaseUrl, statementTimeoutMs));
}

export async function closePools(pools: AppPools): Promise<void> {
  await pools.app.end();
  if (pools.vector) {
    await pools.vector.end();
  }
}
