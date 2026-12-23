import { Directory, File, Paths } from 'expo-file-system';

const MEDIA_DIR_NAME = 'exercise-media';
const inFlightDownloads = new Map<string, Promise<string | null>>();

function sanitizeCacheKey(key: string): string {
  return key
    .replaceAll('..', '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .replace(/^\.+/, '');
}

function getMediaDirectory(): Directory {
  return new Directory(Paths.document, MEDIA_DIR_NAME);
}

function getLocalMediaFile(cacheKey: string): File {
  const safeKey = sanitizeCacheKey(cacheKey);
  return new File(getMediaDirectory(), safeKey);
}

/**
 * Synchronous tier-1 lookup: returns the cached local `file://` URI if the
 * asset is already stored under `Paths.document/exercise-media/{cacheKey}`.
 */
export function getCachedMediaUri(cacheKey: string): string | null {
  try {
    const safeKey = sanitizeCacheKey(cacheKey);
    if (!safeKey) {
      return null;
    }
    const file = getLocalMediaFile(safeKey);
    return file.exists && file.size > 0 ? file.uri : null;
  } catch {
    return null;
  }
}

/**
 * Tier-2 lazy non-blocking download: fetches `remoteUrl` into
 * `Paths.document/exercise-media/{cacheKey}` once when online, deduplicating
 * concurrent requests. Returns `null` immediately on error/offline so the UI
 * falls back cleanly without blocking workout flows.
 */
export async function resolveOrCacheMedia(
  cacheKey: string,
  remoteUrl: string | null,
): Promise<string | null> {
  const safeKey = sanitizeCacheKey(cacheKey);
  if (!safeKey) {
    return null;
  }

  const cached = getCachedMediaUri(safeKey);
  if (cached) {
    return cached;
  }

  if (!remoteUrl || !remoteUrl.startsWith('https://')) {
    return null;
  }

  const existing = inFlightDownloads.get(safeKey);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<string | null> => {
    try {
      const dir = getMediaDirectory();
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }
      const target = getLocalMediaFile(safeKey);
      const downloaded = await File.downloadFileAsync(remoteUrl, target, {
        idempotent: true,
      });
      if (downloaded.exists && downloaded.size > 0) {
        return downloaded.uri;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightDownloads.delete(safeKey);
    }
  })();

  inFlightDownloads.set(safeKey, task);
  return task;
}

/** Backwards-compatible wrapper for legacy ExerciseDB GIF callers. */
export function getCachedExerciseGifUri(exerciseId: string): string | null {
  return getCachedMediaUri(`${exerciseId}.gif`);
}

/** Backwards-compatible wrapper for legacy ExerciseDB GIF callers. */
export async function resolveOrCacheExerciseGif(
  exerciseId: string,
  gifUrl: string | null,
): Promise<string | null> {
  return resolveOrCacheMedia(`${exerciseId}.gif`, gifUrl);
}
