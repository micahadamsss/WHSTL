import { useEffect, useState, type CSSProperties } from "react";
import {
  APP_SHORTCUTS,
  KEYBOARD_BASES,
  KEYBOARD_LAYOUT,
  MODIFIER_NAME,
  MODIFIER_SYMBOL,
  composeHotkey,
  displayHotkey,
  heldModifiers,
  hotkeyLabel,
  isBindable,
  splitHotkey,
  type Modifier,
} from "../tagging/hotkeys";
import {
  APP_ACTION_LABEL,
  bindAppHotkey,
  bindHotkey,
  findCategory,
  hotkeyFor,
  orderedCategories,
  type AppAction,
  type HotkeyBinding,
  type TagSetup,
} from "../tagging/model";
import { TagChip } from "./TagChip";
import "./hotkey-map.css";
import "./tagging.css";

type HotkeyMapProps = {
  setup: TagSetup;
  onChange: (setup: TagSetup) => void;
};

const ON_KEYBOARD = KEYBOARD_BASES;

const BLANK_ACTION: Record<string, AppAction> = {
  Delete: "delete",
  Rename: "rename",
  Play: "play",
  File: "filename",
};

type Arm =
  | { kind: "tag"; binding: HotkeyBinding }
  | { kind: "app"; action: AppAction };

function colorVar(color: string | undefined): CSSProperties | undefined {
  return color ? ({ "--tag-color": color } as CSSProperties) : undefined;
}

function sameMods(a: Modifier[], b: Modifier[]): boolean {
  return a.length === b.length && a.every((m) => b.includes(m));
}

export function HotkeyMap({ setup, onChange }: HotkeyMapProps) {
  const [armed, setArmed] = useState<Arm | null>(null);
  const [layer, setLayer] = useState<Modifier[]>([]);
  const [held, setHeld] = useState<Modifier[]>([]);
  const shown = held.length > 0 ? held : layer;

  useEffect(() => {
    const track = (event: KeyboardEvent) => setHeld(heldModifiers(event));
    const clear = () => setHeld([]);
    window.addEventListener("keydown", track);
    window.addEventListener("keyup", track);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", track);
      window.removeEventListener("keyup", track);
      window.removeEventListener("blur", clear);
    };
  }, []);

  useEffect(() => {
    if (!armed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setArmed(null);
        return;
      }
      const key = hotkeyLabel(event);
      if (!key) return;
      event.preventDefault();
      event.stopPropagation();
      onChange(
        armed.kind === "app"
          ? bindAppHotkey(setup, key, armed.action)
          : bindHotkey(setup, key, armed.binding),
      );
      setArmed(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [armed, setup, onChange]);

  const isArmed = (category: string, value: string) =>
    armed?.kind === "tag" && armed.binding.category === category && armed.binding.value === value;
  const appHotkeys = setup.appHotkeys ?? {};
  const extrasFor = (action: AppAction) =>
    Object.entries(appHotkeys)
      .filter(([, id]) => id === action)
      .map(([key]) => key);

  const bindings = Object.entries(setup.hotkeys).map(([key, binding]) => ({
    key,
    binding,
    ...splitHotkey(key),
  }));
  const layerCount = (mods: Modifier[]) =>
    bindings.filter((b) => ON_KEYBOARD.has(b.base) && sameMods(b.mods, mods)).length;
  const otherBindings = bindings.filter((b) => !ON_KEYBOARD.has(b.base));

  const toggleLayer = (mod: Modifier) =>
    setLayer((current) =>
      current.includes(mod) ? current.filter((m) => m !== mod) : [...current, mod],
    );

  return (
    <div className="hotkey-map">
      <div className="hotkey-map__tags">
        <p className="setup-hint">
          {armed?.kind === "tag"
            ? `Press a key for “${armed.binding.value}” (hold ⇧ ⌥ ⌃ ⌘ for combos), or click one on the keyboard. Esc cancels.`
            : armed?.kind === "app"
              ? `Press a key to also run ${APP_ACTION_LABEL[armed.action]} (hold ⇧ ⌥ ⌃ ⌘ for combos), or click one on the keyboard. Esc cancels.`
              : "Pick a tag, then press the key you want for it. Click Delete, Return, Space, or Tab to add another key for that action. Modifier combos like ⇧D or ⌥D work too."}
        </p>
        {orderedCategories(setup).map((category) => (
          <section key={category.id} className="hotkey-map__group" style={colorVar(category.color)}>
            <span className="setup-heading">
              <span className="tag-category__dot" aria-hidden />
              {category.label}
            </span>
            {category.values.length === 0 ? (
              <span className="setup-hint">No tags yet</span>
            ) : (
              <div className="hotkey-map__values">
                {category.values.map((value) => {
                  const key = hotkeyFor(setup, category.id, value);
                  return (
                    <TagChip
                      key={value}
                      selected={isArmed(category.id, value)}
                      onClick={() =>
                        setArmed(
                          isArmed(category.id, value)
                            ? null
                            : { kind: "tag", binding: { category: category.id, value } },
                        )
                      }
                      onRemove={
                        key ? () => onChange(bindHotkey(setup, key, null)) : undefined
                      }
                      removeLabel={`Clear hotkey for ${value}`}
                    >
                      {value}
                      <kbd
                        className={
                          key ? "tag-choice__key" : "tag-choice__key tag-choice__key--empty"
                        }
                      >
                        {key ? displayHotkey(key) : "—"}
                      </kbd>
                    </TagChip>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>

      <div className="hotkey-map__keyboard-wrap">
        <p className="setup-hint">
          {shown.length === 0
            ? "Click ⇧ ⌥ ⌃ ⌘ on the keyboard, or hold them, to see combo hotkeys."
            : `Showing ${shown.map((m) => MODIFIER_NAME[m]).join(" + ")} combos. Click the lit key again to go back.`}
        </p>

        <div className="hotkey-map__keyboard" aria-label="Keyboard layout">
          {KEYBOARD_LAYOUT.map((row, rowIndex) => (
            <div key={rowIndex} className="hotkey-map__row">
              {row.map((cap, capIndex) => {
                const flex = { flexGrow: cap.kind === "key" ? 1 : cap.width };
                if (cap.kind === "blank") {
                  const actionId = cap.action ? BLANK_ACTION[cap.action] : undefined;
                  const extras = actionId ? extrasFor(actionId) : [];
                  const appArmed = armed?.kind === "app" && armed.action === actionId;
                  if (!actionId) {
                    return (
                      <span
                        key={`blank-${capIndex}`}
                        className="hotkey-map__key hotkey-map__key--blank"
                        style={flex}
                        aria-hidden
                      >
                        <span className="hotkey-map__key-label">{cap.label}</span>
                      </span>
                    );
                  }
                  return (
                    <button
                      key={`blank-${capIndex}`}
                      type="button"
                      className={[
                        "hotkey-map__key",
                        "hotkey-map__key--app",
                        appArmed && "hotkey-map__key--app-armed",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={flex}
                      title={`Add another key for ${cap.action}`}
                      onClick={() =>
                        setArmed(appArmed ? null : { kind: "app", action: actionId })
                      }
                    >
                      <span className="hotkey-map__key-label">{cap.label}</span>
                      <span className="hotkey-map__key-tag">
                        {extras.length > 0
                          ? `${cap.action} · ${extras.map(displayHotkey).join(" ")}`
                          : cap.action}
                      </span>
                    </button>
                  );
                }
                if (cap.kind === "mod") {
                  const on = shown.includes(cap.mod);
                  const count = layerCount([cap.mod]);
                  return (
                    <button
                      key={`${cap.mod}-${cap.side}`}
                      type="button"
                      style={flex}
                      aria-pressed={on}
                      className={
                        on
                          ? "hotkey-map__key hotkey-map__key--mod hotkey-map__key--mod-on"
                          : "hotkey-map__key hotkey-map__key--mod"
                      }
                      title={`Show ${MODIFIER_NAME[cap.mod]} combos`}
                      onClick={() => toggleLayer(cap.mod)}
                    >
                      <span className="hotkey-map__mod-symbol">{MODIFIER_SYMBOL[cap.mod]}</span>
                      <span className="hotkey-map__mod-name">
                        {MODIFIER_NAME[cap.mod].toLowerCase()}
                        {count > 0 && <span className="hotkey-map__mod-count">{count}</span>}
                      </span>
                    </button>
                  );
                }
                const { base } = cap;
                const key = composeHotkey(shown, base);
                const binding = setup.hotkeys[key];
                const extraAction = appHotkeys[key];
                const color = binding ? findCategory(setup, binding.category)?.color : undefined;
                const bindable = isBindable(shown, base);
                const appAction = base === "Z" && shown.length === 1 && shown[0] === "Cmd" ? "Undo" : undefined;
                return (
                  <button
                    key={base}
                    type="button"
                    style={{ ...flex, ...colorVar(color) }}
                    disabled={!bindable && !appAction}
                    className={[
                      "hotkey-map__key",
                      binding && "hotkey-map__key--bound",
                      (appAction || extraAction) && "hotkey-map__key--app",
                      armed && bindable && "hotkey-map__key--target",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    title={
                      appAction
                        ? `${displayHotkey(key)}: ${appAction}`
                        : !bindable
                          ? `${displayHotkey(key)} is used by macOS`
                          : extraAction
                          ? `${displayHotkey(key)}: ${APP_ACTION_LABEL[extraAction]}`
                          : binding
                            ? `${displayHotkey(key)}: ${binding.value}`
                            : displayHotkey(key)
                    }
                    onClick={() => {
                      if (!bindable) return;
                      if (armed?.kind === "app") {
                        onChange(bindAppHotkey(setup, key, armed.action));
                        setArmed(null);
                      } else if (armed?.kind === "tag") {
                        onChange(bindHotkey(setup, key, armed.binding));
                        setArmed(null);
                      } else if (extraAction) {
                        onChange(bindAppHotkey(setup, key, null));
                      } else if (binding) {
                        setArmed({ kind: "tag", binding });
                      }
                    }}
                  >
                    <span className="hotkey-map__key-label">{base}</span>
                    {appAction ? (
                      <span className="hotkey-map__key-tag">{appAction}</span>
                    ) : extraAction ? (
                      <span className="hotkey-map__key-tag">{APP_ACTION_LABEL[extraAction]}</span>
                    ) : (
                      binding && <span className="hotkey-map__key-tag">{binding.value}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="hotkey-map__others">
          <span className="setup-heading">App shortcuts</span>
          <div className="hotkey-map__values">
            {APP_SHORTCUTS.map((item) => {
              const action: AppAction | undefined =
                item.action === "Undo"
                  ? "undo"
                  : item.action === "Delete clip"
                    ? "delete"
                    : item.action === "Rename and next"
                      ? "rename"
                      : item.action === "Play or pause"
                        ? "play"
                        : item.action === "Working filename"
                          ? "filename"
                          : undefined;
              const on = armed?.kind === "app" && armed.action === action;
              return (
                <TagChip
                  key={item.keys}
                  color="#f5c65d"
                  selected={on}
                  onClick={
                    action
                      ? () => setArmed(on ? null : { kind: "app", action })
                      : undefined
                  }
                >
                  <kbd className="tag-choice__key">{item.keys}</kbd>
                  {item.action}
                </TagChip>
              );
            })}
            {Object.entries(appHotkeys).map(([key, action]) => (
              <TagChip
                key={`app-${key}`}
                color="#f5c65d"
                onRemove={() => onChange(bindAppHotkey(setup, key, null))}
                removeLabel={`Clear extra key for ${APP_ACTION_LABEL[action]}`}
              >
                <kbd className="tag-choice__key">{displayHotkey(key)}</kbd>
                {APP_ACTION_LABEL[action]}
              </TagChip>
            ))}
          </div>
        </div>

        {otherBindings.length > 0 && (
          <div className="hotkey-map__others">
            <span className="setup-heading">Other keys</span>
            <div className="hotkey-map__values">
              {otherBindings.map(({ key, binding }) => (
                <TagChip
                  key={key}
                  color={findCategory(setup, binding.category)?.color}
                  onRemove={() => onChange(bindHotkey(setup, key, null))}
                  removeLabel={`Clear hotkey for ${binding.value}`}
                >
                  <kbd className="tag-choice__key">{displayHotkey(key)}</kbd>
                  {binding.value}
                </TagChip>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
