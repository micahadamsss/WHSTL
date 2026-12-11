export type ClipFile = {
  path: string;
  name: string;
  sizeBytes: number;
  /** File creation time, or modified time when creation time isn't available. */
  createdMs?: number;
};

export function formatBytes(total: number): string {
  if (total < 1024) return `${total} B`;
  if (total < 1024 * 1024) return `${(total / 1024).toFixed(1)} KB`;
  if (total < 1024 * 1024 * 1024) return `${(total / (1024 * 1024)).toFixed(1)} MB`;
  return `${(total / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function shortenPath(path: string, max = 42): string {
  if (path.length <= max) return path;
  const tail = path.slice(-Math.floor(max * 0.55));
  return `…${tail}`;
}