import { describe, expect, it } from 'vitest';

import { getDatabaseUrl, normalizePostgresUrl } from './database-url.js';

describe('database URL selection', () => {
  it('prefers a valid direct URL over a malformed database URL', () => {
    expect(
      getDatabaseUrl({
        DATABASE_URL: 'base',
        DIRECT_URL: 'postgresql://db.example:5432/krikbuzz',
      }),
    ).toBe('postgresql://db.example:5432/krikbuzz');
  });

  it('falls back to DATABASE_URL when DIRECT_URL is absent', () => {
    expect(
      getDatabaseUrl({ DATABASE_URL: 'postgres://db.example/krikbuzz' }),
    ).toBe('postgres://db.example/krikbuzz');
  });

  it('removes wrapping quotes from a PostgreSQL URL', () => {
    expect(normalizePostgresUrl('"postgresql://db.example/krikbuzz"')).toBe(
      'postgresql://db.example/krikbuzz',
    );
  });

  it('rejects configurations without a PostgreSQL URL', () => {
    expect(() => getDatabaseUrl({ DATABASE_URL: 'base' })).toThrow(
      'must be a PostgreSQL connection URL',
    );
  });
});

