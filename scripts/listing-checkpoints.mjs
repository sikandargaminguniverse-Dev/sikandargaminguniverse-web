// Working checkpoints stay out of Git and out of the public site's assets.
import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";

export function fileCheckpoint(path, query, options = {}) {
  const clock = options.clock || Date.now;
  const maxAgeMs = options.maxAgeMs ?? 7 * 86400000;
  return {
    async load() {
      try {
        const saved = JSON.parse(await readFile(path, "utf8"));
        const age = clock() - Date.parse(saved.startedAt);
        if (
          saved.version !== 1 ||
          saved.query !== query ||
          !Number.isFinite(age) ||
          age < 0 ||
          age > maxAgeMs ||
          !Array.isArray(saved.items) ||
          saved.items.some(
            (item) =>
              !item ||
              typeof item !== "object" ||
              !Number.isFinite(Date.parse(item.collectedAt || item.lastVerified))
          ) ||
          (saved.checkedIds !== undefined &&
            (!Array.isArray(saved.checkedIds) ||
              saved.checkedIds.some((id) => !/^\d+$/.test(id)))) ||
          !Number.isSafeInteger(saved.nextPage) ||
          saved.nextPage < 0 ||
          !Number.isSafeInteger(saved.received) ||
          saved.received < 0
        )
          return null;
        return saved;
      } catch {
        return null;
      }
    },
    async save(state) {
      await mkdir(dirname(path), { recursive: true });
      const temporary = path + ".tmp";
      await writeFile(temporary, JSON.stringify({ ...state, version: 1, query }) + "\n");
      await rename(temporary, path);
    },
    async clear() {
      await rm(path, { force: true });
    },
  };
}
