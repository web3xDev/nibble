import { DatabaseSync } from 'node:sqlite'

type Change<R> = { op: 'noop'; result: R } | { op: 'set'; value: unknown; result: R } | { op: 'delete'; result: R }

/** The atomic key-value store that MPP uses to remember signed payments. */
export type Store = {
  get: (key: string) => Promise<any>
  put: (key: string, value: any) => Promise<void>
  delete: (key: string) => Promise<void>
  update: <R>(key: string, change: (current: any) => Change<R>) => Promise<R>
}

/**
 * Keeps payment state in an SQLite file, so a restart neither loses signed
 * payments nor accepts one twice. Pass ':memory:' for tests.
 */
export function sqliteStore(path: string): Store {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
  const select = db.prepare('SELECT value FROM entries WHERE key = ?')
  const upsert = db.prepare('INSERT INTO entries VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
  const remove = db.prepare('DELETE FROM entries WHERE key = ?')

  const get = (key: string) => {
    const row = select.get(key)
    return row ? JSON.parse(row.value as string) : null
  }
  return {
    get: async (key) => get(key),
    put: async (key, value) => void upsert.run(key, JSON.stringify(value)),
    delete: async (key) => void remove.run(key),
    async update(key, change) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const outcome = change(get(key))
        if (outcome.op === 'set') upsert.run(key, JSON.stringify(outcome.value))
        if (outcome.op === 'delete') remove.run(key)
        db.exec('COMMIT')
        return outcome.result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}
