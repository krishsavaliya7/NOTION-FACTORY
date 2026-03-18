import fs from 'node:fs/promises';
import path from 'node:path';

const LOCK_DIR = path.resolve(process.cwd(), '.data');
const STALE_THRESHOLD_MS = 30 * 60 * 1000;
const registeredLocks = new Set<string>();

export async function acquireLock(lockName: string): Promise<boolean> {
  const lockPath = path.join(LOCK_DIR, lockName);
  await fs.mkdir(LOCK_DIR, { recursive: true });

  try {
    const existing = await fs.readFile(lockPath, 'utf-8');
    const { pid, timestamp } = JSON.parse(existing);
    const age = Date.now() - timestamp;

    let processAlive = false;
    try {
      process.kill(pid, 0);
      processAlive = true;
    } catch {
      // process dead — stale lock
    }

    if (!processAlive) {
      await fs.unlink(lockPath);
    } else if (age > STALE_THRESHOLD_MS) {
      await fs.unlink(lockPath);
    } else {
      return false;
    }
  } catch {
    // No lock file or parse error — safe to proceed
  }

  try {
    await fs.writeFile(lockPath, JSON.stringify({ pid: process.pid, timestamp: Date.now() }), { flag: 'wx' });
  } catch {
    // Another process beat us to it
    return false;
  }

  return true;
}

export async function releaseLock(lockName: string): Promise<void> {
  const lockPath = path.join(LOCK_DIR, lockName);
  try {
    await fs.unlink(lockPath);
  } catch {
    // already removed
  }
}

export function ensureLockCleanup(lockName: string): void {
  if (registeredLocks.has(lockName)) return;
  registeredLocks.add(lockName);

  const cleanup = () => {
    const lockPath = path.join(LOCK_DIR, lockName);
    try {
      require('node:fs').unlinkSync(lockPath);
    } catch {
      // best effort
    }
  };

  process.on('exit', cleanup);
  process.on('SIGINT', () => { cleanup(); process.exit(1); });
  process.on('SIGTERM', () => { cleanup(); process.exit(0); });
}
