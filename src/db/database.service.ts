import {
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { GoogleAuth } from 'google-auth-library';
import { Pool } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool | null = null;
  private readonly firebaseSqlBaseUrl: string | null = null;
  private readonly gcpProjectId: string | null = null;
  private readonly googleAuth: GoogleAuth | null = null;

  constructor() {
    if (process.env.FIREBASE_SQL_BASE_URL) {
      this.firebaseSqlBaseUrl = process.env.FIREBASE_SQL_BASE_URL.replace(
        /\/+$/,
        '',
      );
      this.gcpProjectId = process.env.GCP_PROJECT_ID || null;
      this.googleAuth = new GoogleAuth({
        scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      });
      this.logger.log(
        `Database mode: Firebase SQL Connect (${this.firebaseSqlBaseUrl})`,
      );
    } else if (process.env.DATABASE_URL) {
      this.pool = new Pool({ connectionString: process.env.DATABASE_URL });
      this.logger.log('Database mode: Direct PostgreSQL (DATABASE_URL)');
    } else {
      this.logger.warn(
        'Database unconfigured: set FIREBASE_SQL_BASE_URL or DATABASE_URL',
      );
    }
  }

  getMode(): 'firebase-sql' | 'postgres' | 'unconfigured' {
    if (this.firebaseSqlBaseUrl) return 'firebase-sql';
    if (this.pool) return 'postgres';
    return 'unconfigured';
  }

  async onModuleDestroy() {
    if (this.pool) {
      await this.pool.end();
    }
  }

  private async rest<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.firebaseSqlBaseUrl || !this.googleAuth) {
      throw new InternalServerErrorException('Base de datos no configurada');
    }

    const client = await this.googleAuth.getClient();
    const tokenRes = await client.getAccessToken();
    const token = typeof tokenRes === 'string' ? tokenRes : tokenRes?.token;
    if (!token) {
      throw new InternalServerErrorException(
        'No se pudo obtener token OAuth para la base de datos',
      );
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(this.gcpProjectId
        ? { 'X-Goog-User-Project': this.gcpProjectId }
        : {}),
      ...((init.headers as Record<string, string>) || {}),
    };

    const url = `${this.firebaseSqlBaseUrl}/${path.replace(/^\/+/, '')}`;
    const res = await fetch(url, { ...init, headers });

    if (!res.ok) {
      const body = await res.text();
      this.logger.error(`SQL REST error ${res.status} on ${path}: ${body}`);
      throw new InternalServerErrorException(
        `Error de base de datos (${res.status}): ${body}`,
      );
    }

    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  async select<T = any>(
    table: string,
    filters: Record<string, string | number> = {},
    orderBy?: string,
  ): Promise<T[]> {
    if (this.firebaseSqlBaseUrl) {
      const params = new URLSearchParams();
      params.set('select', '*');
      for (const [k, v] of Object.entries(filters)) {
        params.set(k, `eq.${v}`);
      }
      if (orderBy) {
        params.set('order', orderBy);
      }
      return this.rest<T[]>(`${table}?${params.toString()}`);
    }

    if (this.pool) {
      const keys = Object.keys(filters);
      const values = Object.values(filters);
      const where =
        keys.length > 0
          ? `WHERE ${keys.map((k, i) => `"${k}" = $${i + 1}`).join(' AND ')}`
          : '';
      const orderClause = orderBy
        ? `ORDER BY ${orderBy
            .split(',')
            .map((part) => {
              const [col, dir] = part.trim().split('.');
              return `"${col}" ${dir?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC'}`;
            })
            .join(', ')}`
        : '';
      const res = await this.pool.query(
        `SELECT * FROM public."${table}" ${where} ${orderClause}`,
        values,
      );
      return res.rows as T[];
    }

    throw new InternalServerErrorException('Base de datos no configurada');
  }

  async insert<T = any>(
    table: string,
    rows: Record<string, any> | Record<string, any>[],
  ): Promise<T[]> {
    const list = Array.isArray(rows) ? rows : [rows];
    if (list.length === 0) return [];

    if (this.firebaseSqlBaseUrl) {
      return this.rest<T[]>(table, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(list),
      });
    }

    if (this.pool) {
      const cols = Object.keys(list[0]);
      const values: any[] = [];
      const placeholders = list.map((row) => {
        const rowPlaceholders = cols.map((col) => {
          values.push(row[col]);
          return `$${values.length}`;
        });
        return `(${rowPlaceholders.join(', ')})`;
      });
      const colList = cols.map((c) => `"${c}"`).join(', ');
      const res = await this.pool.query(
        `INSERT INTO public."${table}" (${colList}) VALUES ${placeholders.join(', ')} RETURNING *`,
        values,
      );
      return res.rows as T[];
    }

    throw new InternalServerErrorException('Base de datos no configurada');
  }

  async update<T = any>(
    table: string,
    filters: Record<string, string | number>,
    payload: Record<string, any>,
  ): Promise<T[]> {
    if (this.firebaseSqlBaseUrl) {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) {
        params.set(k, `eq.${v}`);
      }
      return this.rest<T[]>(`${table}?${params.toString()}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
    }

    if (this.pool) {
      const setKeys = Object.keys(payload);
      const filterKeys = Object.keys(filters);
      const values: any[] = [...Object.values(payload), ...Object.values(filters)];
      const setClause = setKeys.map((k, i) => `"${k}" = $${i + 1}`).join(', ');
      const whereClause = filterKeys
        .map((k, i) => `"${k}" = $${setKeys.length + i + 1}`)
        .join(' AND ');
      const res = await this.pool.query(
        `UPDATE public."${table}" SET ${setClause} WHERE ${whereClause} RETURNING *`,
        values,
      );
      return res.rows as T[];
    }

    throw new InternalServerErrorException('Base de datos no configurada');
  }

  async delete<T = any>(
    table: string,
    filters: Record<string, string | number>,
  ): Promise<T[]> {
    if (this.firebaseSqlBaseUrl) {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) {
        params.set(k, `eq.${v}`);
      }
      return this.rest<T[]>(`${table}?${params.toString()}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      });
    }

    if (this.pool) {
      const filterKeys = Object.keys(filters);
      const values = Object.values(filters);
      const whereClause = filterKeys
        .map((k, i) => `"${k}" = $${i + 1}`)
        .join(' AND ');
      const res = await this.pool.query(
        `DELETE FROM public."${table}" WHERE ${whereClause} RETURNING *`,
        values,
      );
      return res.rows as T[];
    }

    throw new InternalServerErrorException('Base de datos no configurada');
  }
}
