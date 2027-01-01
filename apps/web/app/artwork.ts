import type { Profile } from "./channels.tsx";

export interface Art {
  file: string;
  fit?: "contain";
  order?: number;
}

export type Artwork = Record<string, Art>;

export function artwork(metadata: unknown): Artwork {
  if (typeof metadata === "string") {
    try {
      metadata = JSON.parse(metadata);
    } catch {
      return {};
    }
  }
  if (!metadata || typeof metadata !== "object" || !("artwork" in metadata)) return {};
  const files = metadata.artwork;
  if (!files || typeof files !== "object") return {};
  const result: Artwork = {};
  for (const [id, entry] of Object.entries(files)) {
    const file = entry?.file;
    if (typeof file === "string" && /^[\w-]+\.(png|jpe?g|webp|svg)$/.test(file)) {
      const art: Art = { file };
      if (entry.fit === "contain") art.fit = "contain";
      if (Number.isSafeInteger(entry.order)) art.order = entry.order;
      result[id] = art;
    }
  }
  return result;
}

export function displayProfiles(profiles: Profile[], files?: Artwork) {
  const position = (p: Profile) => files?.[p.id]?.order ?? Number.MAX_SAFE_INTEGER;
  return profiles.toSorted((a, b) => position(a) - position(b));
}

export function profileFor(profiles: Profile[], channels: string[]) {
  if (!channels.length) return;
  const matches = profiles.filter((p) => channels.every((id) => p.channel_ids.includes(id)));
  return matches.length === 1 ? matches[0] : undefined;
}
