import { useState } from "react";
import { Button } from "@radix-ui/themes";
import { importRoster, playerTag, type RosterPlayer } from "../lib/roster";
import { isTauri } from "../lib/tauriEnv";
import "./roster-import.css";

type Row = RosterPlayer & { include: boolean; tag: string };

type RosterImportProps = {
  existing: string[];
  onImport: (values: string[]) => void;
};

export function RosterImport({ existing, onImport }: RosterImportProps) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pad, setPad] = useState(true);
  const [useFirst, setUseFirst] = useState(false);
  const [useLast, setUseLast] = useState(true);
  const [caps, setCaps] = useState(true);

  const applyStyle = (
    nextPad: boolean,
    nextFirst: boolean,
    nextLast: boolean,
    nextCaps: boolean,
  ) => {
    setRows(
      (current) =>
        current?.map((row) => ({
          ...row,
          tag: playerTag(row, nextPad, { first: nextFirst, last: nextLast }, nextCaps),
        })) ?? null,
    );
  };

  const reset = () => {
    setOpen(false);
    setRows(null);
    setError(null);
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const players = await importRoster(url);
      setRows(
        players.map((p) => ({
          ...p,
          include: true,
          tag: playerTag(p, pad, { first: useFirst, last: useLast }, caps),
        })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const changePad = (next: boolean) => {
    setPad(next);
    applyStyle(next, useFirst, useLast, caps);
  };

  const changeFirst = (next: boolean) => {
    setUseFirst(next);
    applyStyle(pad, next, useLast, caps);
  };

  const changeLast = (next: boolean) => {
    setUseLast(next);
    applyStyle(pad, useFirst, next, caps);
  };

  const changeCaps = (next: boolean) => {
    setCaps(next);
    applyStyle(pad, useFirst, useLast, next);
  };

  const chosen = (rows ?? []).filter((row) => row.include && row.tag.trim());

  const finish = (replace: boolean) => {
    const tags = chosen.map((row) => row.tag.trim());
    const base = replace ? [] : existing;
    onImport([...base, ...tags.filter((tag, i) => !base.includes(tag) && tags.indexOf(tag) === i)]);
    reset();
  };

  if (!open) {
    return (
      <button type="button" className="roster-import__open" onClick={() => setOpen(true)}>
        Import roster from a team site…
      </button>
    );
  }

  return (
    <div className="roster-import">
      <form
        className="setup-add"
        onSubmit={(event) => {
          event.preventDefault();
          if (url.trim() && !loading) void load();
        }}
      >
        <input
          className="setup-input"
          value={url}
          placeholder="https://…/roster"
          aria-label="Roster page link"
          autoFocus
          onChange={(event) => setUrl(event.target.value)}
        />
        <Button
          type="submit"
          size="1"
          variant="soft"
          disabled={!url.trim() || loading || !isTauri()}
        >
          {loading ? "Loading…" : "Load"}
        </Button>
        <Button type="button" size="1" variant="ghost" color="gray" onClick={reset}>
          Cancel
        </Button>
      </form>
      {!isTauri() && <p className="setup-hint">Roster import runs in the desktop app.</p>}
      {error && <p className="roster-import__error">{error}</p>}

      {rows && (
        <>
          <div className="roster-import__bar">
            <label className="roster-import__check">
              <input
                type="checkbox"
                checked={rows.every((row) => row.include)}
                onChange={(event) =>
                  setRows(rows.map((row) => ({ ...row, include: event.target.checked })))
                }
              />
              {chosen.length} of {rows.length} players
            </label>
            <label className="roster-import__check">
              <input
                type="checkbox"
                checked={useFirst}
                onChange={(event) => changeFirst(event.target.checked)}
              />
              First name
            </label>
            <label className="roster-import__check">
              <input
                type="checkbox"
                checked={useLast}
                onChange={(event) => changeLast(event.target.checked)}
              />
              Last name
            </label>
            <label className="roster-import__check">
              <input
                type="checkbox"
                checked={pad}
                onChange={(event) => changePad(event.target.checked)}
              />
              Two-digit numbers
            </label>
            <label className="roster-import__check">
              <input
                type="checkbox"
                checked={caps}
                onChange={(event) => changeCaps(event.target.checked)}
              />
              All caps
            </label>
          </div>
          <div className="roster-import__list">
            {rows.map((row, index) => (
              <label key={`${row.name}-${index}`} className="roster-import__row">
                <input
                  type="checkbox"
                  checked={row.include}
                  onChange={(event) =>
                    setRows(
                      rows.map((r, i) =>
                        i === index ? { ...r, include: event.target.checked } : r,
                      ),
                    )
                  }
                />
                <input
                  className="setup-input roster-import__tag"
                  value={row.tag}
                  aria-label={`Tag for ${row.name}`}
                  onChange={(event) =>
                    setRows(
                      rows.map((r, i) => (i === index ? { ...r, tag: event.target.value } : r)),
                    )
                  }
                />
                <span className="roster-import__name">
                  {row.position ? `${row.name} · ${row.position}` : row.name}
                </span>
              </label>
            ))}
          </div>
          <div className="roster-import__actions">
            <Button
              size="1"
              variant="soft"
              color="gray"
              disabled={chosen.length === 0}
              onClick={() => finish(true)}
            >
              Replace players
            </Button>
            <Button size="1" disabled={chosen.length === 0} onClick={() => finish(false)}>
              Add {chosen.length} players
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
