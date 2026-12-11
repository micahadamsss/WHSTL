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
  bindHotkey,
  findCategory,
  hotkeyFor,
  orderedCategories,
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

function colorVar(color: string | undefined): CSSProperties | undefined {
  return color ? ({ "--tag-color": color } as CSSProperties) : undefined;
}

function sameMods(a: Modifier[], b: Modifier[]): boolean {
  return a.length === b.length && a.every((m) => b.includes(m));
}

export function HotkeyMap({ setup, onChange }: HotkeyMapProps) {
  const [armed, setArmed] = useState<HotkeyBinding | null>(null);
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
      onChange(bindHotkey(setup, key, armed));
      setArmed(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [armed, setup, onChange]);

  const isArmed = (category: string, value: string) =>
    armed?.category === category && armed.value === value;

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
          {armed
            ? `Press a key for “${armed.value}” (hold ⇧ ⌥ ⌃ ⌘ for combos), or click one on the keyboard. Esc cancels.`
            : "Pick a tag, then press the key you want for it. Modifier combos like ⇧D or ⌥D work too."}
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
                          isArmed(category.id, value) ? null : { category: category.id, value },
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
                  return (
                    <span
                      key={`blank-${capIndex}`}
                      className={
                        cap.action
                          ? "hotkey-map__key hotkey-map__key--app"
                          : "hotkey-map__key hotkey-map__key--blank"
                      }
                      style={flex}
                      aria-hidden={!cap.action}
                    >
                      <span className="hotkey-map__key-label">{cap.label}</span>
                      {cap.action && <span className="hotkey-map__key-tag">{cap.action}</span>}
                    </span>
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
                      appAction && "hotkey-map__key--app",
                      armed && bindable && "hotkey-map__key--target",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    title={
                      appAction
                        ? `${displayHotkey(key)}: ${appAction}`
                        : !bindable
                          ? `${displayHotkey(key)} is used by macOS`
                          : binding
                            ? `${displayHotkey(key)}: ${binding.value}`
                            : displayHotkey(key)
                    }
                    onClick={() => {
                      if (!bindable) return;
                      if (armed) {
                        onChange(bindHotkey(setup, key, armed));
                        setArmed(null);
                      } else if (binding) {
                        setArmed(binding);
                      }
                    }}
                  >
                    <span className="hotkey-map__key-label">{base}</span>
                    {appAction ? (
                      <span className="hotkey-map__key-tag">{appAction}</span>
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
            {APP_SHORTCUTS.map((item) => (
              <TagChip key={item.keys} color="#f5c65d">
                <kbd className="tag-choice__key">{item.keys}</kbd>
                {item.action}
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
