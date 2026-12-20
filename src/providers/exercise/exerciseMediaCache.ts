import { Directory, File, Paths } from 'expo-file-system';

const MEDIA_DIR_NAME = 'exercise-media';
const inFlightDownloads = new Map<string, Promise<string | null>>();

function sanitizeExerciseId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '');
}

function getMediaDirectory(): Directory {
  return new Directory(Paths.document, MEDIA_DIR_NAME);
}

function getLocalGifFile(exerciseId: string): File {
  const safeId = sanitizeExerciseId(exerciseId);
  return new File(getMediaDirectory(), `${safeId}.gif`);
}

/**
 * Synchronous tier-1 lookup: returns the cached local `file://` URI if the
 * GIF is already stored under `Paths.document/exercise-media/{id}.gif`.
 */
export function getCachedExerciseGifUri(exerciseId: string): string | null {
  try {
    const safeId = sanitizeExerciseId(exerciseId);
    if (!safeId) {
      return null;
    }
    const file = getLocalGifFile(safeId);
    return file.exists && file.size > 0 ? file.uri : null;
  } catch {
    return null;
  }
}

/**
 * Tier-2 lazy non-blocking download: fetches `gifUrl` into
 * `Paths.document/exercise-media/{id}.gif` once when online, deduplicating
 * concurrent requests. Returns `null` immediately on error/offline so the UI
 * falls back cleanly to the monochrome silhouette + instructions.
 */
export async function resolveOrCacheExerciseGif(
  exerciseId: string,
  gifUrl: string | null,
): Promise<string | null> {
  const safeId = sanitizeExerciseId(exerciseId);
  if (!safeId) {
    return null;
  }

  const cached = getCachedExerciseGifUri(safeId);
  if (cached) {
    return cached;
  }

  if (!gifUrl || !gifUrl.startsWith('https://')) {
    return null;
  }

  const existing = inFlightDownloads.get(safeId);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<string | null> => {
    try {
      const dir = getMediaDirectory();
      if (!dir.exists) {
        dir.create({ intermediates: true, idempotent: true });
      }
      const target = getLocalGifFile(safeId);
      const downloaded = await File.downloadFileAsync(gifUrl, target, {
        idempotent: true,
      });
      if (downloaded.exists && downloaded.size > 0) {
        return downloaded.uri;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightDownloads.delete(safeId);
    }
  })();

  inFlightDownloads.set(safeId, task);
  return task;
}
