import type { Profile } from "./channels.tsx";

export interface Art {
  file: string;
  fit?: "contain";
  order?: number;
}

export type Artwork = Record<string, Art>;

function record(value: unknown): Record<string, unknown> {
  if (value == null) return {};
  if (typeof value !== "object" || Array.isArray(value))
    throw new Error("Organization settings could not be read.");
  return value as Record<string, unknown>;
}

function settings(value: unknown) {
  return record(typeof value === "string" ? JSON.parse(value) : value);
}

export function withAvatar(metadata: unknown, id: string, photo: string | null) {
  const next = { ...settings(metadata) };
  const avatars = { ...record(next.avatars) };
  if (photo) avatars[id] = photo;
  else delete avatars[id];
  if (Object.keys(avatars).length) next.avatars = avatars;
  else delete next.avatars;
  return next;
}

export function artwork(metadata: unknown): Artwork {
  let data;
  try {
    data = settings(metadata);
  } catch {
    return {};
  }
  const files = data.artwork && typeof data.artwork === "object" ? data.artwork : {};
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
  if (data.avatars && typeof data.avatars === "object") {
    for (const [id, file] of Object.entries(data.avatars)) {
      if (
        id.startsWith("prof_") &&
        typeof file === "string" &&
        file.length <= 32768 &&
        /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(file)
      ) {
        result[id] = { ...result[id], file };
      }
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
