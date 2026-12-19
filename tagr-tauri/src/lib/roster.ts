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
  utah: "UTA",
};

const NBA_TEAMS: Record<string, string> = {
  hawks: "1610612737",
  celtics: "1610612738",
  nets: "1610612751",
  hornets: "1610612766",
  bulls: "1610612741",
  cavaliers: "1610612739",
  mavericks: "1610612742",
  mavs: "1610612742",
  nuggets: "1610612743",
  pistons: "1610612765",
  warriors: "1610612744",
  rockets: "1610612745",
  pacers: "1610612754",
  clippers: "1610612746",
  lakers: "1610612747",
  grizzlies: "1610612763",
  heat: "1610612748",
  bucks: "1610612749",
  timberwolves: "1610612750",
  pelicans: "1610612740",
  knicks: "1610612752",
  thunder: "1610612760",
  magic: "1610612753",
  sixers: "1610612755",
  suns: "1610612756",
  blazers: "1610612757",
  kings: "1610612758",
  spurs: "1610612759",
  raptors: "1610612761",
  jazz: "1610612762",
  wizards: "1610612764",
};

const NBA_HOSTS: Record<string, string> = {
  "hawks.com": "hawks",
  "celtics.com": "celtics",
  "hornets.com": "hornets",
  "bulls.com": "bulls",
  "cavs.com": "cavaliers",
  "mavs.com": "mavericks",
  "nuggets.com": "nuggets",
  "pistons.com": "pistons",
  "warriors.com": "warriors",
  "rockets.com": "rockets",
  "pacers.com": "pacers",
  "clippers.com": "clippers",
  "lakers.com": "lakers",
  "grizzlies.com": "grizzlies",
  "heat.com": "heat",
  "bucks.com": "bucks",
  "timberwolves.com": "timberwolves",
  "pelicans.com": "pelicans",
  "okcthunder.com": "thunder",
  "orlandomagic.com": "magic",
  "sixers.com": "sixers",
  "suns.com": "suns",
  "blazers.com": "blazers",
  "trailblazers.com": "blazers",
  "spurs.com": "spurs",
  "raptors.com": "raptors",
  "utahjazz.com": "jazz",
  "wizards.com": "wizards",
};

const NHL_HOSTS: Record<string, string> = {
  "anaheimducks.com": "ducks",
  "bostonbruins.com": "bruins",
  "buffalosabres.com": "sabres",
  "calgaryflames.com": "flames",
  "carolinahurricanes.com": "hurricanes",
  "chicagoblackhawks.com": "blackhawks",
  "coloradoavalanche.com": "avalanche",
  "columbusbluejackets.com": "bluejackets",
  "dallasstars.com": "stars",
  "detroitredwings.com": "redwings",
  "edmontonoilers.com": "oilers",
  "floridapanthers.com": "panthers",
  "lakings.com": "kings",
  "minnesotawild.com": "wild",
  "nashvillepredators.com": "predators",
  "njdevils.com": "devils",
  "newyorkislanders.com": "islanders",
  "nyrangers.com": "rangers",
  "ottawasenators.com": "senators",
  "philadelphiaflyers.com": "flyers",
  "pittsburghpenguins.com": "penguins",
  "sjsharks.com": "sharks",
  "seattlekraken.com": "kraken",
  "stlouisblues.com": "blues",
  "tampabaylightning.com": "lightning",
  "mapleleafs.com": "mapleleafs",
  "canucks.com": "canucks",
  "vegasgoldenknights.com": "goldenknights",
  "washingtoncaps.com": "capitals",
  "winnipegjets.com": "jets",
  "utahmammoth.com": "utah",
};

const MLB_HOSTS: Record<string, string> = {
  "angels.com": "angels",
  "astros.com": "astros",
  "athletics.com": "athletics",
  "bluejays.com": "bluejays",
  "braves.com": "braves",
  "brewers.com": "brewers",
  "cardinals.com": "cardinals",
  "cubs.com": "cubs",
  "dbacks.com": "dbacks",
  "dodgers.com": "dodgers",
  "sfgiants.com": "giants",
  "cleguardians.com": "guardians",
  "mariners.com": "mariners",
  "marlins.com": "marlins",
  "mets.com": "mets",
  "nationals.com": "nationals",
  "orioles.com": "orioles",
  "padres.com": "padres",
  "phillies.com": "phillies",
  "pirates.com": "pirates",
  "texasrangers.com": "rangers",
  "raysbaseball.com": "rays",
  "reds.com": "reds",
  "redsox.com": "redsox",
  "rockies.com": "rockies",
  "royals.com": "royals",
  "tigers.com": "tigers",
  "twins.com": "twins",
  "whitesox.com": "whitesox",
  "yankees.com": "yankees",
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

function normalizeName(name: string): string {
  const text = clean(name);
  const flipped = /^([^,]+),\s*(.+)$/.exec(text);
  return flipped ? `${flipped[2]} ${flipped[1]}` : text;
}

function player(name: string, number: string, position = ""): RosterPlayer {
  const normalized = normalizeName(name);
  return {
    name: normalized,
    number: clean(number).replace(/^#/, ""),
    lastName: lastNameOf(normalized),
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
  const marked =
    root.querySelector("[data-test-id='s-person-details__bio-stats-person-position-short']") ??
    root.querySelector(".sidearm-roster-player-position-long-short.hide-on-medium") ??
    root.querySelector(".sidearm-roster-player-position .text-bold") ??
    root.querySelector(".sidearm-roster-player-position") ??
    root.querySelector(".rp_position_short");
  if (!marked) return "";
  return textWithout(
    marked,
    ".sr-only, .sidearm-roster-player-height, .sidearm-roster-player-weight, .sidearm-roster-player-custom1, .sidearm-roster-player-custom2, .sidearm-roster-player-custom3",
  );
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
    const position = positionOf(row.player_position);
    const number = jerseyOf(row);
    if (!number && !position) continue;
    seen.add(name.toLowerCase());
    players.push(player(name, number, position || positionOf(row.position)));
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
    const nba = parseNbaRosterRows(
      data && typeof data === "object" && !Array.isArray(data)
        ? (data as { results?: { roster?: unknown } }).results?.roster
        : undefined,
    );
    if (nba.length > 0) return nba;
    return parseMlbApi(data);
  } catch {
    return [];
  }
}

function parseNbaRosterRows(rows: unknown): RosterPlayer[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const name =
      (typeof row.displayName === "string" && row.displayName) ||
      (typeof row.name === "string" && row.name) ||
      [row.firstName, row.lastName].filter((part) => typeof part === "string" && part).join(" ");
    if (!name) return [];
    const number =
      typeof row.number === "string" || typeof row.number === "number"
        ? String(row.number)
        : typeof row.jerseyNumber === "string" || typeof row.jerseyNumber === "number"
          ? String(row.jerseyNumber)
          : "";
    const position =
      (typeof row.positionAbbreviation === "string" && row.positionAbbreviation) ||
      (typeof row.position === "string" && row.position) ||
      "";
    return [player(name, number, position)];
  });
}

function parseNbaNext(html: string): RosterPlayer[] {
  const match = /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!match) return [];
  try {
    const data = JSON.parse(match[1]) as {
      props?: { pageProps?: { rosterData?: { roster?: unknown } } };
      results?: { roster?: unknown };
    };
    const rows = data.props?.pageProps?.rosterData?.roster ?? data.results?.roster;
    return parseNbaRosterRows(rows);
  } catch {
    return [];
  }
}

/** Some NBA team pages embed the roster in the HTML after the scripts load their data shape. */
function parseNbaEmbedded(html: string): RosterPlayer[] {
  const text = html.replace(/\\"/g, '"');
  const players: RosterPlayer[] = [];
  const pattern =
    /"firstName"\s*:\s*"([^"]+)"\s*,\s*"lastName"\s*:\s*"([^"]+)"\s*,\s*"number"\s*:\s*"([^"]*)"\s*,\s*"position"\s*:\s*"([^"]*)"/g;
  for (const match of text.matchAll(pattern)) {
    players.push(player(`${match[1]} ${match[2]}`, match[3], match[4]));
  }
  return uniquePlayers(players);
}

function sliceJsonArray(text: string, start: number): string {
  if (text[start] !== "[") return "";
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === "[") depth += 1;
    if (char === "]") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return "";
}

/** Some SIDEARM pages ship the roster as JSON and leave the visible list as a Vue template. */
function parseSidearmJson(html: string): RosterPlayer[] {
  const players: RosterPlayer[] = [];
  let from = 0;
  while (from < html.length) {
    const marker = html.indexOf('"players":[', from);
    if (marker < 0) break;
    const start = marker + '"players":'.length;
    const raw = sliceJsonArray(html, start);
    from = start + 1;
    if (!raw) continue;
    try {
      const rows = JSON.parse(raw) as unknown;
      if (!Array.isArray(rows)) continue;
      for (const item of rows) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        if (row.rp_hide === true) continue;
        const name = [row.first_name, row.last_name]
          .filter((part) => typeof part === "string" && part.trim())
          .join(" ");
        if (!name) continue;
        const number =
          (typeof row.jersey_number === "string" && row.jersey_number) ||
          (typeof row.jersey_number === "number" && String(row.jersey_number)) ||
          (typeof row.jersey_number_2 === "string" && row.jersey_number_2) ||
          "";
        const position =
          (typeof row.position_short === "string" && row.position_short) ||
          (typeof row.position_long === "string" && row.position_long) ||
          "";
        players.push(player(name, number, position));
      }
    } catch {
      continue;
    }
  }
  return uniquePlayers(players);
}

function prestoCardPosition(card: Element): string {
  for (const node of card.querySelectorAll(".bio-attr-short .text-muted, .bio-attr-short span")) {
    const text = clean(node.textContent);
    if (!text || /^(fr|so|jr|sr|gr|fy|r-fr|r-so|r-jr|r-sr)\.?$/i.test(text)) continue;
    if (/^\d/.test(text)) continue;
    return text;
  }
  return "";
}

/** Newer Presto pages show player cards instead of the older bio-link labels. */
function parsePrestoCards(doc: Document): RosterPlayer[] {
  const players: RosterPlayer[] = [];
  for (const card of doc.querySelectorAll(".player-card")) {
    const first = clean(card.querySelector(".firstname")?.textContent);
    const last = clean(card.querySelector(".lastname")?.textContent);
    const name = [first, last].filter(Boolean).join(" ") || clean(card.querySelector(".name")?.textContent);
    if (!name) continue;
    const jersey = card.querySelector("[aria-label*='Jersey Number'], [aria-label*='jersey number'], .number");
    const label = clean(jersey?.getAttribute("aria-label"));
    const labeled = /jersey number\s+(\S+)/i.exec(label)?.[1] ?? "";
    const number = labeled || clean(jersey?.textContent);
    players.push(player(name, number, prestoCardPosition(card)));
  }
  return uniquePlayers(players);
}

/** Team Rosters WordPress pages list each player in a tile with a "Last, First" name. */
function parseRosterTiles(doc: Document): RosterPlayer[] {
  const players: RosterPlayer[] = [];
  for (const tile of doc.querySelectorAll(".player-tile, .player-info-container")) {
    const name = clean(tile.querySelector(".player-name")?.textContent);
    if (!name) continue;
    const number = clean(tile.querySelector(".player-number")?.textContent);
    let position = "";
    for (const row of tile.querySelectorAll("tr")) {
      const label = clean(row.querySelector(".lf-col, td")?.textContent).toLowerCase();
      if (label.startsWith("pos")) {
        position = clean(row.querySelector(".rt-col")?.textContent || row.querySelectorAll("td")[1]?.textContent);
        break;
      }
    }
    players.push(player(name, number, position));
  }
  return uniquePlayers(players);
}

/** Presto roster pages label each player "Name: jersey number N: full bio". */
function parsePresto(doc: Document): RosterPlayer[] {
  const players: RosterPlayer[] = [];
  for (const link of doc.querySelectorAll<HTMLAnchorElement>("a[aria-label]")) {
    const label = clean(link.getAttribute("aria-label"));
    const match = /^(.+?):\s*jersey number\s+(\S+)\s*:\s*full bio$/i.exec(label);
    if (!match) continue;
    const row = link.closest("tr");
    let position = "";
    if (row) {
      for (const cell of row.querySelectorAll("td, th")) {
        const labelText = clean(cell.querySelector(".label")?.textContent).toLowerCase();
        if (labelText.startsWith("pos")) {
          position = clean(cell.textContent).replace(/^(position|pos)\.?:?\s*/i, "");
          break;
        }
      }
    }
    players.push(player(match[1], match[2], position));
  }
  return uniquePlayers(players);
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
  const links = [
    ...cell.querySelectorAll<HTMLAnchorElement>(
      "a[data-resource-id='AthleteName'], a[href*='/player'], a[href*='/players/'], a[href*='/players-roster/'], a[href*='/roster/'], a[href*='/bios/'], a",
    ),
  ];
  for (const link of links) {
    const text = textWithout(link, ".roster-jersey, .jersey, .sr-only, picture, img, source");
    if (text) return text;
    const title = clean(link.getAttribute("title"));
    if (title) return title;
  }
  return textWithout(cell, ".roster-jersey, .jersey, .sr-only, picture, img, source");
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
  const sidearmJson = parseSidearmJson(html);
  if (sidearmJson.length > 0) return sidearmJson;
  const nuxt = parseNuxt(html);
  if (nuxt.length > 0) return nuxt;
  const presto = parsePresto(doc);
  if (presto.length > 0) return presto;
  const prestoCards = parsePrestoCards(doc);
  if (prestoCards.length > 0) return prestoCards;
  const tiles = parseRosterTiles(doc);
  if (tiles.length > 0) return tiles;
  const embedded = parseNbaEmbedded(html);
  if (embedded.length > 0) return embedded;
  const mlb = parseMlbHtml(doc);
  if (mlb.length > 0) return mlb;
  return parseTables(doc);
}

/** NHL.com roster pages are client-rendered, so import reads the public roster API instead. */
export function rosterFetchUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const nhlSlug =
      host === "nhl.com"
        ? parsed.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? ""
        : NHL_HOSTS[host] ?? "";
    if (nhlSlug && NHL_TEAMS[nhlSlug]) {
      const parts = parsed.pathname.split("/").filter(Boolean);
      const rosterPath = host !== "nhl.com" || parts[1]?.toLowerCase() === "roster";
      if (rosterPath) {
        return `https://api-web.nhle.com/v1/roster/${NHL_TEAMS[nhlSlug]}/current`;
      }
    }
    const mlbSlug = MLB_HOSTS[host];
    if (mlbSlug && /roster/i.test(parsed.pathname)) {
      return `https://www.mlb.com/${mlbSlug}/roster`;
    }
    const nbaSlug =
      host === "nba.com"
        ? parsed.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? ""
        : NBA_HOSTS[host] ?? "";
    if (nbaSlug && NBA_TEAMS[nbaSlug]) {
      const parts = parsed.pathname.split("/").filter(Boolean);
      const rosterPath = host !== "nba.com" || parts.some((part) => /roster|player/i.test(part));
      if (rosterPath) {
        return `https://content-api-prod.nba.com/public/1/leagues/nba/teams/${NBA_TEAMS[nbaSlug]}/roster`;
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

function nbaRosterApi(url: string): string {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const slug =
      host === "nba.com"
        ? parsed.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? ""
        : NBA_HOSTS[host] ?? "";
    const teamId = NBA_TEAMS[slug];
    return teamId ? `https://content-api-prod.nba.com/public/1/leagues/nba/teams/${teamId}/roster` : "";
  } catch {
    return "";
  }
}

function collegeRosterFallbacks(url: string): string[] {
  try {
    const parsed = new URL(url.trim());
    const path = parsed.pathname.replace(/\/+$/, "");
    const swaps: Array<[RegExp, string]> = [
      [/\/sports\/wbkb(?:\/\d{4}-\d{2})?\/roster$/i, "/sports/womens-basketball/roster"],
      [/\/sports\/mbkb(?:\/\d{4}-\d{2})?\/roster$/i, "/sports/mens-basketball/roster"],
      [/\/sports\/w-baskbl(?:\/roster)?$/i, "/sports/w-baskbl/2026-27/roster"],
      [/\/sports\/m-baskbl(?:\/roster)?$/i, "/sports/m-baskbl/2026-27/roster"],
      [/\/sports\/wbkb$/i, "/sports/wbkb/2026-27/roster"],
      [/\/sports\/mbkb$/i, "/sports/mbkb/2026-27/roster"],
    ];
    const out: string[] = [];
    for (const [pattern, replacement] of swaps) {
      if (!pattern.test(path)) continue;
      const next = `${parsed.origin}${path.replace(pattern, replacement)}`;
      if (next !== url) out.push(next);
    }
    const seasonSport = /\/sports\/(wbkb|mbkb|w-baskbl|m-baskbl)\/roster$/i.exec(path);
    if (seasonSport) {
      out.push(`${parsed.origin}/sports/${seasonSport[1]}/2026-27/roster`);
      out.push(`${parsed.origin}/sports/${seasonSport[1]}/2025-26/roster`);
    }
    return [...new Set(out)];
  } catch {
    return [];
  }
}

async function readRoster(url: string): Promise<{ html: string; players: RosterPlayer[] }> {
  const html = await invoke<string>("fetch_roster_page", { url });
  return { html, players: parseRoster(html) };
}

export async function importRoster(url: string): Promise<RosterPlayer[]> {
  const source = url.trim();
  const fetched = rosterFetchUrl(source);
  let html = "";
  let players: RosterPlayer[] = [];
  try {
    const first = await readRoster(fetched);
    html = first.html;
    players = first.players;
  } catch (error) {
    if (collegeRosterFallbacks(source).length === 0) throw error;
  }
  players = await fillMlbNumbers(fetched, html, players);
  if (players.length === 0) {
    for (const fallback of collegeRosterFallbacks(source)) {
      try {
        const next = await readRoster(fallback);
        if (next.players.length > 0) {
          players = next.players;
          break;
        }
      } catch {
        continue;
      }
    }
  }
  if (players.length === 0) {
    const api = nbaRosterApi(source);
    if (api) {
      try {
        const body = await invoke<string>("fetch_roster_page", { url: api });
        players = parseRoster(body);
      } catch {
        players = [];
      }
    }
  }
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
