import { DatabaseSync } from 'node:sqlite'

const RETRY_MS = 100
const SQLITE_BUSY = 5

/** Tasks with the same file run one after another, also across processes. A crash releases the lock. */
export async function inTurn<T>(path: string, task: () => Promise<T>): Promise<T> {
  const lock = new DatabaseSync(path)
  try {
    while (!tryLock(lock)) await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    return await task()
  } finally {
    lock.close()
  }
}

function tryLock(lock: DatabaseSync): boolean {
  try {
    lock.exec('BEGIN EXCLUSIVE')
    return true
  } catch (error) {
    if ((error as { errcode?: number }).errcode === SQLITE_BUSY) return false
    throw error
  }
}
