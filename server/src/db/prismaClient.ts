import { PrismaClient } from '@prisma/client';

/**
 * Shared Prisma client instance.
 * Explicitly forwards process.env.DATABASE_URL when present so test runners
 * and multi-environment deployments cannot silently fall back to .env (dev.db).
 */
export const prisma = new PrismaClient(
  process.env.DATABASE_URL
    ? { datasources: { db: { url: process.env.DATABASE_URL } } }
    : undefined
);

export function getDatabaseProviderLabel(): 'SQLite' | 'PostgreSQL' | 'Unknown' {
  const url = (process.env.DATABASE_URL || '').toLowerCase();
  if (url.startsWith('file:') || url.includes('sqlite')) return 'SQLite';
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) return 'PostgreSQL';
  return 'Unknown';
}

