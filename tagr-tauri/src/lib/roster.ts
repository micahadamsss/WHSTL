import { invoke } from "@tauri-apps/api/core";

export type RosterPlayer = { name: string; number: string; lastName: string };

const SUFFIXES = new Set(["JR", "SR", "II", "III", "IV", "V"]);

function clean(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

export function firstNameOf(name: string): string {
  return clean(name).split(" ").filter(Boolean)[0] ?? "";
}

export function lastNameOf(name: string): string {
  const words = clean(name).split(" ").filter(Boolean);
  while (
    words.length > 1 &&
    SUFFIXES.has(words[words.length - 1].replace(/[.,]/g, "").toUpperCase())
  ) {
    words.pop();
  }
  return (words[words.length - 1] ?? "").replace(/,$/, "");
}

function player(name: string, number: string): RosterPlayer {
  return { name: clean(name), number: clean(number).replace(/^#/, ""), lastName: lastNameOf(name) };
}

/** SIDEARM's current sites label every player card link "Name jersey number 3 full bio". */
function parseNextGen(doc: Document): RosterPlayer[] {
  const out: RosterPlayer[] = [];
  const seen = new Set<string>();
  for (const link of doc.querySelectorAll<HTMLAnchorElement>("a[aria-label][href*='/roster/']")) {
    const href = link.getAttribute("href") ?? "";
    if (/\/roster\/(coaches|staff)\//.test(href) || seen.has(href)) continue;
    const match = /^(.+?)(?:\s+jersey number\s+(\S+))?\s+full bio$/i.exec(
      clean(link.getAttribute("aria-label")),
    );
    if (!match || /^visit\s/i.test(match[1])) continue;
    seen.add(href);
    out.push(player(match[1], match[2] ?? ""));
  }
  return out;
}

/** Older SIDEARM sites list players as `li.sidearm-roster-player`. */
function parseClassic(doc: Document): RosterPlayer[] {
  return [...doc.querySelectorAll(".sidearm-roster-player")].flatMap((row) => {
    const name = clean(
      row.querySelector(".sidearm-roster-player-name a, .sidearm-roster-player-name h3")
        ?.textContent,
    );
    const number = clean(
      row.querySelector(".sidearm-roster-player-jersey-number, .sidearm-roster-player-jersey")
        ?.textContent,
    );
    return name ? [player(name, number)] : [];
  });
}

const NUXT_WRAPPERS = new Set([
  "Reactive",
  "ShallowReactive",
  "Ref",
  "ShallowRef",
  "EmptyRef",
  "EmptyShallowRef",
  "Set",
]);

function resolveNuxt(
  data: unknown[],
  index: number,
  depth = 0,
  seen: Set<number> = new Set(),
): unknown {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= data.length ||
    depth > 8 ||
    seen.has(index)
  ) {
    return undefined;
  }
  const nextSeen = new Set(seen);
  nextSeen.add(index);
  const value = data[index];
  if (
    Array.isArray(value) &&
    typeof value[0] === "string" &&
    NUXT_WRAPPERS.has(value[0]) &&
    value.length === 2 &&
    typeof value[1] === "number"
  ) {
    return resolveNuxt(data, value[1], depth + 1, nextSeen);
  }
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === "number")) {
      return value.map((item) => resolveNuxt(data, item as number, depth + 1, nextSeen));
    }
    return undefined;
  }
  if (value && typeof value === "object") {
    const record: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      record[key] = typeof item === "number" ? resolveNuxt(data, item, depth + 1, nextSeen) : item;
    }
    return record;
  }
  return value;
}

function jerseyOf(record: Record<string, unknown>): string {
  const label = record.jersey_number_label;
  if (typeof label === "string" && /^\d{1,3}$/.test(label.trim())) return label.trim();
  if (typeof label === "number" && Number.isFinite(label)) return String(label);
  const number = record.jersey_number;
  if (typeof number === "number" && Number.isFinite(number)) return String(number);
  if (typeof number === "string" && number.trim()) return number.trim();
  return "";
}

/** WMT sites (such as nusports.com) ship the roster inside a Nuxt data payload, not in the HTML cards. */
function parseNuxt(html: string): RosterPlayer[] {
  const match = /<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!match) return [];
  let data: unknown[];
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    if (!Array.isArray(parsed)) return [];
    data = parsed;
  } catch {
    return [];
  }

  const seen = new Set<string>();
  const players: RosterPlayer[] = [];
  for (let index = 0; index < data.length; index += 1) {
    if (!data[index] || typeof data[index] !== "object" || Array.isArray(data[index])) continue;
    const record = resolveNuxt(data, index);
    if (!record || typeof record !== "object" || Array.isArray(record)) continue;
    const row = record as Record<string, unknown>;
    const name = typeof row.full_name === "string" ? row.full_name : "";
    const last = typeof row.last_name === "string" ? row.last_name : "";
    if (!name || !last || seen.has(name.toLowerCase())) continue;
    const number = jerseyOf(row);
    if (!number) continue;
    seen.add(name.toLowerCase());
    players.push(player(name, number));
  }
  return players;
}

export function parseRoster(html: string): RosterPlayer[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const cards = parseNextGen(doc);
  if (cards.length > 0) return cards;
  const classic = parseClassic(doc);
  if (classic.length > 0) return classic;
  return parseNuxt(html);
}

export async function importRoster(url: string): Promise<RosterPlayer[]> {
  const html = await invoke<string>("fetch_roster_page", { url });
  const players = parseRoster(html);
  if (players.length === 0) {
    throw new Error("No players found on that roster page.");
  }
  return players;
}

export type TagNameParts = { first: boolean; last: boolean };

/** "03 WEST" by default. First and last name can each be included; `pad` turns 1–9 into 01–09. */
function cased(value: string, caps: boolean): string {
  return caps ? value.toUpperCase() : value;
}

export function playerTag(
  person: RosterPlayer,
  pad: boolean,
  names: TagNameParts = { first: false, last: true },
  caps = true,
): string {
  const num = pad && /^[1-9]$/.test(person.number) ? `0${person.number}` : person.number;
  const name = [
    names.first ? cased(firstNameOf(person.name), caps) : "",
    names.last ? cased(person.lastName, caps) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return [num, name].filter(Boolean).join(" ");
}
