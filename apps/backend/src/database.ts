import './neon.js';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';

export interface Sql {
  query(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}

@Injectable()
export class Database {
  private readonly pool = process.env.DATABASE_URL
    ? new Pool({
        connectionString: process.env.DATABASE_URL,
        connectionTimeoutMillis: 5000,
      })
    : undefined;

  async transaction<T>(work: (sql: Sql) => Promise<T>) {
    if (!this.pool)
      throw new ServiceUnavailableException('Database not configured');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() {
    await this.pool?.end();
  }
}
