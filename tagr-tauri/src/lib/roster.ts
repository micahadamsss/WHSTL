import { invoke } from "@tauri-apps/api/core";

export type RosterPlayer = {
  name: string;
  number: string;
  lastName: string;
  position: string;
};

const SUFFIXES = new Set(["JR", "SR", "II", "III", "IV", "V"]);

const NHL_TEAMS: Record<string, string> = {
  ducks: "ANA",
  bruins: "BOS",
  sabres: "BUF",
  flames: "CGY",
  hurricanes: "CAR",
  blackhawks: "CHI",
  avalanche: "COL",
  bluejackets: "CBJ",
  stars: "DAL",
  redwings: "DET",
  oilers: "EDM",
  panthers: "FLA",
  kings: "LAK",
  wild: "MIN",
  canadiens: "MTL",
  predators: "NSH",
  devils: "NJD",
  islanders: "NYI",
  rangers: "NYR",
  senators: "OTT",
  flyers: "PHI",
  penguins: "PIT",
  sharks: "SJS",
  kraken: "SEA",
  blues: "STL",
  lightning: "TBL",
  mapleleafs: "TOR",
  canucks: "VAN",
  goldenknights: "VGK",
  capitals: "WSH",
  jets: "WPG",
  mammoth: "UTA",
};

const NHL_POSITIONS: Record<string, string> = {
  centers: "C",
  "left wings": "LW",
  "right wings": "RW",
  defense: "D",
  defensemen: "D",
  goalies: "G",
  forwards: "F",
};

const MLB_SECTIONS: Record<string, string> = {
  pitchers: "P",
  catchers: "C",
  infielders: "IF",
  outfielders: "OF",
  "designated hitter": "DH",
  "designated hitters": "DH",
};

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

function player(name: string, number: string, position = ""): RosterPlayer {
  return {
    name: clean(name),
    number: clean(number).replace(/^#/, ""),
    lastName: lastNameOf(name),
    position: clean(position),
  };
}

function uniquePlayers(players: RosterPlayer[]): RosterPlayer[] {
  const seen = new Set<string>();
  const out: RosterPlayer[] = [];
  for (const person of players) {
    if (!person.name) continue;
    const key = `${person.name.toLowerCase()}|${person.number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(person);
  }
  return out;
}

function headerKey(text: string): string {
  return clean(text).toLowerCase().replace(/[^a-z0-9#]+/g, "");
}

function isNameHeader(key: string): boolean {
  return key === "name" || key === "player" || key === "athlete" || key === "playername";
}

function isNumberHeader(key: string): boolean {
  return (
    key === "no" ||
    key === "number" ||
    key === "num" ||
    key === "#" ||
    key === "jersey" ||
    key === "jerseynumber"
  );
}

function isPositionHeader(key: string): boolean {
  return key === "pos" || key === "position";
}

function textWithout(root: Element, selector: string): string {
  const clone = root.cloneNode(true) as Element;
  for (const node of clone.querySelectorAll(selector)) node.remove();
  for (const node of clone.querySelectorAll(".sr-only")) node.remove();
  return clean(clone.textContent);
}

function positionFromLabel(root: Element | null): string {
  if (!root) return "";
  const marked = root.querySelector(
    "[data-test-id='s-person-details__bio-stats-person-position-short'], .sidearm-roster-player-position .text-bold, .sidearm-roster-player-position, .rp_position_short",
  );
  if (marked) return textWithout(marked, ".sr-only, .sidearm-roster-player-height, .sidearm-roster-player-weight");
  return "";
}

/** SIDEARM's current sites label every player card link "Name jersey number N full bio". */
function parseNextGen(doc: Document): RosterPlayer[] {
  const out: RosterPlayer[] = [];
  const seen = new Set<string>();
  for (const link of doc.querySelectorAll<HTMLAnchorElement>("a[aria-label][href*='/roster/']")) {
    const href = link.getAttribute("href") ?? "";
    if (/\/roster\/(coaches|staff)\//.test(href) || seen.has(href)) continue;
    const label = clean(link.getAttribute("aria-label"));
    if (/view full bio$/i.test(label)) continue;
    const match = /^(.+?)(?:\s+jersey number\s+(\S+))?\s+full bio$/i.exec(label);
    if (!match || /^visit\s/i.test(match[1])) continue;
    seen.add(href);
    const card =
      link.closest("[data-test-id='s-person-card-list__root'], .s-person-card, li") ??
      link.parentElement;
    out.push(player(match[1], match[2] ?? "", positionFromLabel(card)));
  }
  return out;
}

/** Older SIDEARM sites list players as `li.sidearm-roster-player`. */
function parseClassic(doc: Document): RosterPlayer[] {
  return [...doc.querySelectorAll(".sidearm-roster-player")].flatMap((row) => {
    const name = clean(
      row.querySelector(".sidearm-roster-player-name a")?.textContent ||
        row.querySelector(".sidearm-roster-player-name h3")?.textContent,
    );
    const number = clean(
      row.querySelector(".sidearm-roster-player-jersey-number")?.textContent ||
        row.querySelector(".sidearm-roster-player-jersey")?.textContent,
    );
    return name ? [player(name, number, positionFromLabel(row))] : [];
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

function positionOf(value: unknown): string {
  if (typeof value === "string") return clean(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  if (typeof record.abbreviation === "string" && record.abbreviation.trim()) {
    return record.abbreviation.trim();
  }
  if (typeof record.name === "string") return clean(record.name);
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
    players.push(player(name, number, positionOf(row.player_position) || positionOf(row.position)));
  }
  return players;
}

function localizedName(value: unknown): string {
  if (typeof value === "string") return clean(value);
  if (value && typeof value === "object" && "default" in value) {
    const text = (value as { default?: unknown }).default;
    return typeof text === "string" ? clean(text) : "";
  }
  return "";
}

function parseNhlJson(data: unknown): RosterPlayer[] {
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const record = data as Record<string, unknown>;
  const groups: Array<[string, string]> = [
    ["forwards", "F"],
    ["defensemen", "D"],
    ["goalies", "G"],
  ];
  if (!groups.some(([key]) => Array.isArray(record[key]))) return [];
  const players: RosterPlayer[] = [];
  for (const [key, fallback] of groups) {
    const rows = record[key];
    if (!Array.isArray(rows)) continue;
    for (const item of rows) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const name = [localizedName(row.firstName), localizedName(row.lastName)]
        .filter(Boolean)
        .join(" ");
      if (!name) continue;
      const number =
        typeof row.sweaterNumber === "number"
          ? String(row.sweaterNumber)
          : typeof row.sweaterNumber === "string"
            ? row.sweaterNumber
            : "";
      const position =
        typeof row.positionCode === "string" && row.positionCode.trim()
          ? row.positionCode.trim()
          : fallback;
      players.push(player(name, number, position));
    }
  }
  return players;
}

function parseMlbApi(data: unknown): RosterPlayer[] {
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const rows = (data as { roster?: unknown }).roster;
  if (!Array.isArray(rows)) return [];
  const players: RosterPlayer[] = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const person = row.person;
    const name =
      person && typeof person === "object" && typeof (person as { fullName?: unknown }).fullName === "string"
        ? (person as { fullName: string }).fullName
        : "";
    if (!name) continue;
    const number = typeof row.jerseyNumber === "string" ? row.jerseyNumber : "";
    players.push(player(name, number, positionOf(row.position)));
  }
  return players;
}

function parseJsonRoster(text: string): RosterPlayer[] {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return [];
  try {
    const data = JSON.parse(trimmed) as unknown;
    const nhl = parseNhlJson(data);
    if (nhl.length > 0) return nhl;
    return parseMlbApi(data);
  } catch {
    return [];
  }
}

function parseNbaNext(html: string): RosterPlayer[] {
  const match = /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!match) return [];
  try {
    const data = JSON.parse(match[1]) as {
      props?: { pageProps?: { rosterData?: { roster?: unknown } } };
    };
    const rows = data.props?.pageProps?.rosterData?.roster;
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const name =
        (typeof row.displayName === "string" && row.displayName) ||
        (typeof row.name === "string" && row.name) ||
        "";
      if (!name) return [];
      const number = typeof row.number === "string" || typeof row.number === "number" ? String(row.number) : "";
      const position =
        (typeof row.positionAbbreviation === "string" && row.positionAbbreviation) ||
        (typeof row.position === "string" && row.position) ||
        "";
      return [player(name, number, position)];
    });
  } catch {
    return [];
  }
}

function sectionPosition(label: string): string {
  const key = clean(label).toLowerCase();
  return NHL_POSITIONS[key] || MLB_SECTIONS[key] || clean(label);
}

function tableTitle(table: Element): string {
  const wrap = table.closest(".ResponsiveTable, .Roster__MixedTable, section, article");
  const title = wrap?.querySelector(".Table__Title, caption, h2, h3");
  if (title) return clean(title.textContent);
  let node: Element | null = table;
  while (node) {
    const prev = node.previousElementSibling;
    if (prev && /^(H1|H2|H3|H4|CAPTION)$/.test(prev.tagName)) return clean(prev.textContent);
    node = node.parentElement;
  }
  return "";
}

function headerCells(table: HTMLTableElement): string[] {
  const row = table.tHead?.rows[0] ?? table.rows[0];
  if (!row) return [];
  return [...row.cells].map((cell) => headerKey(cell.textContent ?? ""));
}

function cellName(cell: Element): string {
  const link = cell.querySelector(
    "a[data-resource-id='AthleteName'], a[href*='/player'], a[href*='/players/'], a[href*='/roster/'], a",
  );
  const source = link ?? cell;
  return textWithout(source, ".roster-jersey, .jersey, .sr-only");
}

function cellNumber(row: Element, numberIndex: number): string {
  if (numberIndex >= 0) {
    const cell = row instanceof HTMLTableRowElement ? row.cells[numberIndex] : null;
    if (cell) return clean(cell.textContent);
  }
  return clean(row.querySelector(".roster-jersey, .jersey, .roster_jerseynum")?.textContent);
}

/** ESPN roster tables put the name and jersey in one cell. NHL pages use the section title as position. */
function parseEspn(doc: Document): RosterPlayer[] {
  const players: RosterPlayer[] = [];
  for (const table of doc.querySelectorAll("table")) {
    if (!table.querySelector(".roster-jersey")) continue;
    const headers = headerCells(table);
    const posIndex = headers.findIndex(isPositionHeader);
    const fallback = sectionPosition(tableTitle(table));
    for (const row of table.querySelectorAll("tbody tr")) {
      const jersey = row.querySelector(".roster-jersey");
      if (!jersey) continue;
      const nameCell =
        jersey.closest("td, th") ??
        row.querySelector("a[data-resource-id='AthleteName']")?.closest("td, th");
      const name = nameCell ? cellName(nameCell) : "";
      if (!name) continue;
      const position =
        posIndex >= 0 && row instanceof HTMLTableRowElement
          ? clean(row.cells[posIndex]?.textContent)
          : fallback;
      players.push(player(name, clean(jersey.textContent), position || fallback));
    }
  }
  return uniquePlayers(players);
}

/** MLB.com roster tables list the name and jersey together, with position in the section heading. */
function parseMlbHtml(doc: Document): RosterPlayer[] {
  const players: RosterPlayer[] = [];
  for (const table of doc.querySelectorAll("table")) {
    if (!table.querySelector("td.info a[href*='/player/'], span.jersey")) continue;
    let section = "";
    for (const row of table.querySelectorAll("tr")) {
      const heading = row.querySelector("td[colspan]");
      if (heading && !row.querySelector("td.info")) {
        section = sectionPosition(heading.textContent ?? "");
        continue;
      }
      const info = row.querySelector("td.info");
      if (!info) continue;
      const name = clean(info.querySelector("a")?.textContent);
      if (!name) continue;
      const number = clean(info.querySelector(".jersey")?.textContent);
      players.push(player(name, number, section));
    }
  }
  return uniquePlayers(players);
}

/** Shared table reader for pages that split player, number, and position into columns. */
function parseTables(doc: Document): RosterPlayer[] {
  const players: RosterPlayer[] = [];
  for (const table of doc.querySelectorAll("table")) {
    const headers = headerCells(table);
    const nameIndex = headers.findIndex(isNameHeader);
    const numberIndex = headers.findIndex(isNumberHeader);
    const posIndex = headers.findIndex(isPositionHeader);
    const hasJersey = Boolean(table.querySelector(".roster-jersey, .jersey, .roster_jerseynum"));
    if (nameIndex < 0 || (numberIndex < 0 && !hasJersey)) continue;
    const fallback = sectionPosition(tableTitle(table));
    const bodyRows = table.tBodies.length > 0 ? [...table.tBodies].flatMap((body) => [...body.rows]) : [...table.rows].slice(1);
    for (const row of bodyRows) {
      const nameCell = row.cells[nameIndex];
      if (!nameCell) continue;
      const name = cellName(nameCell);
      if (!name || isNameHeader(headerKey(name))) continue;
      const number = cellNumber(row, numberIndex);
      const position =
        posIndex >= 0 ? clean(row.cells[posIndex]?.textContent) : fallback;
      if (!number && !position) continue;
      players.push(player(name, number, position));
    }
  }
  return uniquePlayers(players);
}

export function parseRoster(html: string): RosterPlayer[] {
  const json = parseJsonRoster(html);
  if (json.length > 0) return uniquePlayers(json);

  const doc = new DOMParser().parseFromString(html, "text/html");
  const espn = parseEspn(doc);
  if (espn.length > 0) return espn;
  const nba = parseNbaNext(html);
  if (nba.length > 0) return uniquePlayers(nba);
  const cards = parseNextGen(doc);
  if (cards.length > 0) return uniquePlayers(cards);
  const classic = parseClassic(doc);
  if (classic.length > 0) return uniquePlayers(classic);
  const nuxt = parseNuxt(html);
  if (nuxt.length > 0) return nuxt;
  const mlb = parseMlbHtml(doc);
  if (mlb.length > 0) return mlb;
  return parseTables(doc);
}

/** NHL.com roster pages are client-rendered, so import reads the public roster API instead. */
export function rosterFetchUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "nhl.com") {
      const parts = parsed.pathname.split("/").filter(Boolean);
      const slug = parts[0]?.toLowerCase() ?? "";
      if (parts[1]?.toLowerCase() === "roster" && NHL_TEAMS[slug]) {
        return `https://api-web.nhle.com/v1/roster/${NHL_TEAMS[slug]}/current`;
      }
    }
  } catch {
    return url;
  }
  return url;
}

function mlbTeamId(html: string): string {
  return (
    /[?&]teamId=(\d+)/.exec(html)?.[1] ??
    /"teamId"\s*:\s*(\d+)/.exec(html)?.[1] ??
    ""
  );
}

function mlbRosterType(url: string): string {
  return /40-?man/i.test(url) ? "40Man" : "active";
}

async function fillMlbNumbers(
  url: string,
  html: string,
  players: RosterPlayer[],
): Promise<RosterPlayer[]> {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return players;
  }
  if (host !== "mlb.com") return players;
  if (players.length > 0 && players.every((person) => person.number)) return players;
  const teamId = mlbTeamId(html);
  if (!teamId) return players;
  try {
    const api = await invoke<string>("fetch_roster_page", {
      url: `https://statsapi.mlb.com/api/v1/teams/${teamId}/roster?rosterType=${mlbRosterType(url)}`,
    });
    const filled = parseMlbApi(JSON.parse(api) as unknown);
    if (filled.length === 0) return players;
    if (players.length === 0) return filled;
    const byName = new Map(filled.map((person) => [person.name.toLowerCase(), person]));
    return players.map((person) => {
      const match = byName.get(person.name.toLowerCase());
      if (!match) return person;
      return {
        ...person,
        number: person.number || match.number,
        position: match.position || person.position,
      };
    });
  } catch {
    return players;
  }
}

export async function importRoster(url: string): Promise<RosterPlayer[]> {
  const source = url.trim();
  const html = await invoke<string>("fetch_roster_page", { url: rosterFetchUrl(source) });
  const players = await fillMlbNumbers(source, html, parseRoster(html));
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
