import dns from 'dns';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';

dns.setDefaultResultOrder('ipv4first');

declare global {
  var _prismaPool: pg.Pool | undefined;
  var _prismaPoolUrl: string | undefined;
  var _prismaClient: PrismaClient | undefined;
  var _prismaSeedDone: boolean | undefined;
  var _prismaSeedPromise: Promise<void> | undefined;
}

export function getRawDatabaseUrl(): string {
  let raw = (process.env.DATABASE_URL || '').trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  return raw;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getRawDatabaseUrl());
}

export interface DatabaseDiagnostics {
  configured: boolean;
  validUrl: boolean;
  protocol: string;
  hostKind: 'supabase-direct' | 'supabase-pooler' | 'localhost' | 'other' | 'invalid';
  port: string;
  hasBracketsPlaceholder: boolean;
}

export function getDatabaseDiagnostics(): DatabaseDiagnostics {
  const connectionString = getRawDatabaseUrl();
  if (!connectionString) {
    return {
      configured: false,
      validUrl: false,
      protocol: '',
      hostKind: 'invalid',
      port: '',
      hasBracketsPlaceholder: false,
    };
  }
  const hasBracketsPlaceholder = /\[YOUR[-_ ]?PASSWORD\]/i.test(connectionString);
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    let hostKind: DatabaseDiagnostics['hostKind'] = 'other';
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      hostKind = 'localhost';
    } else if (/^db\.[a-z0-9-]+\.supabase\.co$/i.test(host)) {
      hostKind = 'supabase-direct';
    } else if (host.endsWith('.pooler.supabase.com')) {
      hostKind = 'supabase-pooler';
    }
    return {
      configured: true,
      validUrl: parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:',
      protocol: parsed.protocol.replace(':', ''),
      hostKind,
      port: parsed.port || 'default',
      hasBracketsPlaceholder,
    };
  } catch {
    return {
      configured: true,
      validUrl: false,
      protocol: '',
      hostKind: 'invalid',
      port: '',
      hasBracketsPlaceholder,
    };
  }
}

function buildPoolConfig(connectionString: string): pg.PoolConfig {
  const parsed = new URL(connectionString);
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const sslMode = parsed.searchParams.get('sslmode');
  const useSsl = !isLocal && sslMode !== 'disable';
  if (useSsl && sslMode) {
    parsed.searchParams.delete('sslmode');
  }
  return {
    connectionString: parsed.toString(),
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    max: 10,
    keepAlive: true,
    connectionTimeoutMillis: 15000,
  };
}

export function getPrisma(): PrismaClient {
  const connectionString = getRawDatabaseUrl();
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const diag = getDatabaseDiagnostics();
  if (diag.hasBracketsPlaceholder) {
    throw new Error('DATABASE_URL still contains the [YOUR-PASSWORD] placeholder.');
  }
  if (!diag.validUrl) {
    throw new Error(
      `DATABASE_URL is not a valid PostgreSQL connection string (detected protocol: "${diag.protocol || 'unknown'}").`,
    );
  }

  if (global._prismaPool && global._prismaPoolUrl !== connectionString) {
    void global._prismaPool.end().catch(() => {});
    global._prismaPool = undefined;
    global._prismaClient = undefined;
    global._prismaSeedDone = false;
  }

  if (!global._prismaPool) {
    global._prismaPoolUrl = connectionString;
    global._prismaPool = new pg.Pool(buildPoolConfig(connectionString));
    global._prismaPool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err);
    });
  }

  if (!global._prismaClient) {
    const adapter = new PrismaPg(global._prismaPool);
    global._prismaClient = new PrismaClient({ adapter });
  }

  return global._prismaClient;
}

export function getPgPool(): pg.Pool {
  getPrisma();
  if (!global._prismaPool) {
    throw new Error('PostgreSQL connection pool is not initialized.');
  }
  return global._prismaPool;
}

export async function ensureSeeded(): Promise<void> {
  if (global._prismaSeedDone) return;
  if (global._prismaSeedPromise) {
    await global._prismaSeedPromise;
    return;
  }

  global._prismaSeedPromise = (async () => {
    const prisma = getPrisma();
    const existingSettings = await prisma.portalSettings.findUnique({
      where: { id: 'default' },
    });

    if (!existingSettings) {
      await prisma.portalSettings.create({
        data: {
          id: 'default',
          teacherInviteCode: process.env.TEACHER_INVITE_CODE || 'PPDK-2026-TCH',
          institutionName: 'PPDK Universiti Sains Malaysia',
        },
      });
    }

    const permCount = await prisma.rolePermission.count();
    if (permCount === 0) {
      await prisma.rolePermission.createMany({
        data: [
          {
            id: 'perm-1',
            capability: 'Manage User Accounts & Roles',
            admin: true,
            teacher: false,
            student: false,
            sortOrder: 1,
          },
          {
            id: 'perm-2',
            capability: 'Approve & Manage Teacher Accounts',
            admin: true,
            teacher: false,
            student: false,
            sortOrder: 2,
          },
          {
            id: 'perm-3',
            capability: 'Delete Students & Classes, Manage All Records',
            admin: true,
            teacher: false,
            student: false,
            sortOrder: 3,
          },
          {
            id: 'perm-4',
            capability: 'Manage Assigned Students, Classes & Learning Goals',
            admin: true,
            teacher: true,
            student: false,
            sortOrder: 4,
          },
          {
            id: 'perm-5',
            capability: 'Author Pronunciation Content, Plan Lessons & Monitor Progress',
            admin: true,
            teacher: true,
            student: false,
            sortOrder: 5,
          },
          {
            id: 'perm-6',
            capability: 'Approve Pronunciation Content for Learners',
            admin: true,
            teacher: false,
            student: false,
            sortOrder: 6,
          },
          {
            id: 'perm-7',
            capability: 'Access Own Student Dashboard, Pronunciation Practice & Preferences',
            admin: false,
            teacher: false,
            student: true,
            sortOrder: 7,
          },
        ],
        skipDuplicates: true,
      });
    }

    global._prismaSeedDone = true;
  })().finally(() => {
    global._prismaSeedPromise = undefined;
  });

  await global._prismaSeedPromise;
}
