const POSTGRES_URL_PATTERN = /^postgres(?:ql)?:\/\//i;

export function normalizePostgresUrl(
  value: string | undefined,
): string | undefined {
  const trimmed = value?.trim();

  if (!trimmed) {
    return undefined;
  }

  const unquoted =
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
      ? trimmed.slice(1, -1).trim()
      : trimmed;

  return POSTGRES_URL_PATTERN.test(unquoted) ? unquoted : undefined;
}

export function getDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const connectionString =
    normalizePostgresUrl(env.DIRECT_URL) ??
    normalizePostgresUrl(env.DATABASE_URL);

  if (!connectionString) {
    throw new Error(
      'DIRECT_URL or DATABASE_URL must be a PostgreSQL connection URL',
    );
  }

  return connectionString;
}

