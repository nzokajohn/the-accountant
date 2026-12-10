import path from 'path';

const pathQueues = new Map();

/**
 * Serializes async read-modify-write operations targeting the same vault file path
 * within the Node process so interleaved awaits can never clobber concurrent writes.
 *
 * @template T
 * @param {string} filePath
 * @param {() => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export function withPathLock(filePath, fn) {
  const key = path.resolve(String(filePath || ''));
  const prev = pathQueues.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  const tail = prev.then(() => current);
  pathQueues.set(key, tail);

  return prev
    .catch(() => {})
    .then(() => fn())
    .finally(() => {
      release();
      if (pathQueues.get(key) === tail) {
        pathQueues.delete(key);
      }
    });
}
