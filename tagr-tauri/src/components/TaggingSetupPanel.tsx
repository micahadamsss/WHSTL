import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Button, Flex, Switch } from "@radix-ui/themes";
import { DragChips } from "./DragChips";
import { FilenameExample, FilenameOrder } from "./FilenameOrder";
import { TagChip } from "./TagChip";
import { GlassPanel } from "./GlassPanel";
import { GlassSelect, type GlassSelectOption } from "./GlassSelect";
import { HotkeyMap } from "./HotkeyMap";
import { RosterImport } from "./RosterImport";
import type { TaggingSession } from "../hooks/useTaggingSession";
import {
  addCategory,
  BRACKET_CLOSE,
  BRACKET_OPEN,
  CATEGORY_COLORS,
  categoryColorName,
  hasGameTag,
  removeCategory,
  setGameTagEnabled,
  slotLabel,
  updateCategory,
  type Separator,
  type TagCategory,
} from "../tagging/model";
import "./panel-button.css";
import "./tagging.css";

const NEW_PRESET = "__new__";

// Radix Select can't use whitespace-only values, so separators go through named keys.
const SEPARATOR_KEY: Record<Separator, string> = {
  _: "underscore",
  " ": "space",
  "-": "dash",
  ".": "dot",
};

const SEPARATOR_BY_KEY: Record<string, Separator> = {
  underscore: "_",
  space: " ",
  dash: "-",
  dot: ".",
};

const SEPARATOR_OPTIONS: GlassSelectOption[] = [
  { value: "underscore", label: "Underscore (_)" },
  { value: "space", label: "Space" },
  { value: "dash", label: "Dash (-)" },
  { value: "dot", label: "Dot (.)" },
];

type TaggingSetupPanelProps = {
  session: TaggingSession;
  onEdit: () => void;
};

export function TaggingSetupPanel({ session, onEdit }: TaggingSetupPanelProps) {
  return (
    <GlassPanel className="setup-card">
      <Flex direction="column" gap="2">
        <div className="setup-card__title">
          <span className="section-label">Tagging setup</span>
          <span className="section-label setup-card__dash" aria-hidden>
            -
          </span>
          <span className="section-label setup-card__preset">
            {session.presetName}
            {session.dirty && <span> · unsaved</span>}
          </span>
        </div>
        <Button
          size="2"
          variant="outline"
          color="gray"
          className="panel-button panel-button--active"
          onClick={onEdit}
        >
          Edit setup…
        </Button>
      </Flex>
    </GlassPanel>
  );
}

type Tab = "tags" | "hotkeys";

/** What to do once unsaved edits are saved or discarded. */
type Pending = { kind: "close" } | { kind: "switch"; id: string } | { kind: "new" };

export function SetupDialog({
  session,
  onClose,
}: {
  session: TaggingSession;
  onClose: () => void;
}) {
  const { setup, setSetup } = session;
  const [tab, setTab] = useState<Tab>("tags");
  const [pending, setPending] = useState<Pending | null>(null);

  const perform = useCallback(
    (action: Pending) => {
      setPending(null);
      if (action.kind === "close") onClose();
      else if (action.kind === "new") session.newPreset();
      else session.selectPreset(action.id);
    },
    [onClose, session],
  );

  const request = useCallback(
    (action: Pending) => {
      if (session.dirty) setPending(action);
      else perform(action);
    },
    [session.dirty, perform],
  );

  const requestClose = useCallback(() => request({ kind: "close" }), [request]);

  useEffect(() => {
    if (!session.dirty) setPending(null);
  }, [session.dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);

  return (
    <div className="setup-dialog" role="presentation" onClick={requestClose}>
      <div
        className="setup-dialog__card glass-panel"
        role="dialog"
        aria-label="Edit tagging setup"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="glass-panel__inner">
          <div className="setup-dialog__top">
            <span className="section-label">Tagging setup</span>
            <div className="setup-tabs" role="tablist">
              {(["tags", "hotkeys"] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? "setup-tab setup-tab--on" : "setup-tab"}
                  onClick={() => setTab(id)}
                >
                  {id === "tags" ? "Tags" : "Hotkeys"}
                </button>
              ))}
            </div>
          </div>

          {tab === "hotkeys" ? (
            <HotkeyMap setup={setup} onChange={setSetup} />
          ) : (
            <div className="setup-dialog__body">
              <div className="setup-dialog__column">
                <div className="setup-field">
                  <span className="setup-heading">Preset</span>
                  <GlassSelect
                    ariaLabel="Preset"
                    value={session.activePresetId}
                    options={[
                      { value: NEW_PRESET, label: "New Preset", dividerAfter: true },
                      ...session.presets.map((preset) => ({
                        value: preset.id,
                        label: preset.scope === "team" ? `${preset.name} · Team` : preset.name,
                      })),
                    ]}
                    onValueChange={(value) => {
                      if (value === NEW_PRESET) request({ kind: "new" });
                      else if (value !== session.activePresetId)
                        request({ kind: "switch", id: value });
                    }}
                  />
                  <div className="setup-preset-row">
                    <input
                      className="setup-input"
                      value={session.presetName}
                      aria-label="Preset name"
                      placeholder="Preset name"
                      onChange={(event) => session.setPresetName(event.target.value)}
                    />
                    <Button
                      size="1"
                      variant="soft"
                      color="gray"
                      disabled={session.presets.length <= 1}
                      onClick={session.deletePreset}
                    >
                      Delete
                    </Button>
                  </div>
                </div>

                <div className="setup-field">
                  <span className="setup-heading">Filename Order</span>
                  <FilenameOrder
                    setup={setup}
                    onChange={(structure) => setSetup({ ...setup, structure })}
                  />
                </div>

                <div className="setup-field">
                  <span className="setup-heading">Separate tags with</span>
                  <GlassSelect
                    ariaLabel="Separate tags with"
                    value={SEPARATOR_KEY[setup.separator]}
                    options={SEPARATOR_OPTIONS}
                    onValueChange={(value) =>
                      setSetup({ ...setup, separator: SEPARATOR_BY_KEY[value] ?? "_" })
                    }
                  />
                </div>

                <div className="setup-field">
                  <span className="setup-heading">Custom text</span>
                  <GlassSelect
                    ariaLabel="Custom text"
                    value={
                      setup.structure.some(
                        (slot) =>
                          slot === setup.customTextBefore &&
                          slot !== BRACKET_OPEN &&
                          slot !== BRACKET_CLOSE,
                      ) || setup.customTextBefore === "end"
                        ? setup.customTextBefore
                        : "shot_ranking"
                    }
                    options={[
                      ...setup.structure
                        .filter((slot) => slot !== BRACKET_OPEN && slot !== BRACKET_CLOSE)
                        .map((slot) => ({
                          value: slot,
                          label: `Before ${slotLabel(setup, slot)}`,
                        })),
                      { value: "end", label: "At the end" },
                    ]}
                    onValueChange={(value) => setSetup({ ...setup, customTextBefore: value })}
                  />
                </div>

                <div className="setup-field">
                  <span className="setup-heading">Example</span>
                  <FilenameExample setup={setup} />
                </div>
              </div>

              <div className="setup-dialog__categories">
                <GlassPanel
                  className={
                    hasGameTag(setup)
                      ? "setup-category setup-game-tag"
                      : "setup-category setup-game-tag setup-game-tag--off"
                  }
                  style={{ "--tag-color": setup.gameTagColor } as CSSProperties}
                >
                  <div className="setup-category__head">
                    <ColorDotPicker
                      label="Game tag"
                      color={setup.gameTagColor}
                      onChange={(gameTagColor) => setSetup({ ...setup, gameTagColor })}
                    />
                    <span className="setup-heading">Game tag</span>
                    <span className="setup-game-tag__state">
                      {hasGameTag(setup) ? "In filename" : "Off"}
                    </span>
                    <Switch
                      size="1"
                      checked={hasGameTag(setup)}
                      aria-label="Use game tag"
                      onCheckedChange={(on) => setSetup(setGameTagEnabled(setup, on))}
                    />
                  </div>
                  <input
                    className="setup-input"
                    value={setup.gameTag}
                    aria-label="Game tag"
                    placeholder="e.g. 2627MBBvsMSU"
                    disabled={!hasGameTag(setup)}
                    onChange={(event) => setSetup({ ...setup, gameTag: event.target.value })}
                  />
                </GlassPanel>
                {setup.categories.map((category) => (
                  <CategoryEditor
                    key={category.id}
                    category={category}
                    onChange={(patch) => setSetup(updateCategory(setup, category.id, patch))}
                    onRemove={() => setSetup(removeCategory(setup, category.id))}
                  />
                ))}
                <AddCategory onAdd={(label) => setSetup(addCategory(setup, label))} />
              </div>
            </div>
          )}

          <div className="setup-dialog__footer">
            {pending ? (
              <>
                <span className="setup-dialog__status setup-dialog__status--ask">
                  Save changes to “{session.presetName.trim() || "Untitled preset"}”
                  {pending.kind === "close" ? "?" : " before switching?"}
                </span>
                <Button size="2" variant="ghost" color="gray" onClick={() => setPending(null)}>
                  Keep editing
                </Button>
                <Button
                  size="2"
                  variant="soft"
                  color="gray"
                  onClick={() => {
                    session.discardChanges();
                    perform(pending);
                  }}
                >
                  Discard
                </Button>
                <Button
                  size="2"
                  onClick={() => {
                    session.savePreset();
                    perform(pending);
                  }}
                >
                  {pending.kind === "close" ? "Save & close" : "Save & switch"}
                </Button>
              </>
            ) : (
              <>
                <span className="setup-dialog__status">
                  {session.dirty
                    ? "Unsaved changes"
                    : session.isDefaultProfile
                      ? "Default profile"
                      : "Saved"}
                </span>
                {!session.dirty && !session.isDefaultProfile && (
                  <Button size="2" variant="soft" color="gray" onClick={session.makeDefault}>
                    Make default
                  </Button>
                )}
                {session.canSharePreset && (
                  <Button size="2" variant="soft" color="gray" onClick={session.sharePreset}>
                    Share with team
                  </Button>
                )}
                <Button
                  size="2"
                  variant="soft"
                  className="setup-dialog__save"
                  disabled={!session.dirty}
                  onClick={session.savePreset}
                >
                  {session.dirty ? "Save as default" : "Saved"}
                </Button>
                <Button size="2" onClick={requestClose}>
                  Done
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ColorDotPicker({
  label,
  color,
  onChange,
}: {
  label: string;
  color: string;
  onChange: (color: string) => void;
}) {
  const [pickingColor, setPickingColor] = useState(false);
  const [pickerStyle, setPickerStyle] = useState<CSSProperties>({});
  const colorRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!pickingColor) return;
    const place = () => {
      const box = colorRef.current?.getBoundingClientRect();
      if (!box) return;
      setPickerStyle({ top: box.bottom + 6, left: box.left });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [pickingColor]);

  useEffect(() => {
    if (!pickingColor) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (colorRef.current?.contains(target) || pickerRef.current?.contains(target)) return;
      setPickingColor(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setPickingColor(false);
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [pickingColor]);

  return (
    <div className="tag-category__color" ref={colorRef}>
      <button
        type="button"
        className="tag-category__dot tag-category__dot--pick"
        aria-label={`${label} color, ${categoryColorName(color)}`}
        title={categoryColorName(color)}
        aria-expanded={pickingColor}
        aria-haspopup="listbox"
        onClick={() => setPickingColor((open) => !open)}
      >
        <span className="tag-category__color-name">{categoryColorName(color)}</span>
      </button>
      {pickingColor &&
        createPortal(
          <div
            ref={pickerRef}
            className="tag-color-picker"
            role="listbox"
            aria-label={`${label} colors`}
            style={pickerStyle}
          >
            {CATEGORY_COLORS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="option"
                aria-selected={color === item.value}
                aria-label={item.name}
                title={item.name}
                className={
                  color === item.value
                    ? "tag-color-picker__swatch tag-color-picker__swatch--on"
                    : "tag-color-picker__swatch"
                }
                style={{ background: item.value }}
                onClick={() => {
                  onChange(item.value);
                  setPickingColor(false);
                }}
              >
                <span className="tag-color-picker__name">{item.name}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

function CategoryEditor({
  category,
  onChange,
  onRemove,
}: {
  category: TagCategory;
  onChange: (patch: Partial<Omit<TagCategory, "id">>) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState("");
  const { values } = category;

  return (
    <GlassPanel
      className="setup-category"
      style={{ "--tag-color": category.color } as CSSProperties}
    >
      <div className="setup-category__head">
        <ColorDotPicker
          label={category.label}
          color={category.color}
          onChange={(color) => onChange({ color })}
        />
        {category.custom ? (
          <input
            className="setup-category__name"
            value={category.label}
            aria-label="Tag group name"
            onChange={(event) => onChange({ label: event.target.value })}
            onBlur={(event) => {
              if (!event.target.value.trim()) onChange({ label: "Untitled group" });
            }}
          />
        ) : (
          <span className="setup-heading">{category.label}</span>
        )}
        {category.custom && (
          <button
            type="button"
            className="tag-category__clear setup-category__remove"
            onClick={onRemove}
          >
            Remove group
          </button>
        )}
      </div>
      {values.length === 0 ? (
        <div className="setup-values">
          <span className="setup-hint">No tags yet</span>
        </div>
      ) : (
        <DragChips
          className="setup-values"
          values={values}
          onReorder={(next) => onChange({ values: next })}
          render={(value, drag) => (
            <TagChip
              onRemove={() => onChange({ values: values.filter((item) => item !== value) })}
              removeLabel={`Remove ${value}`}
              {...drag}
            >
              {value}
            </TagChip>
          )}
        />
      )}
      <form
        className="setup-add"
        onSubmit={(event) => {
          event.preventDefault();
          const next = draft.trim();
          if (!next || values.includes(next)) return;
          onChange({ values: [...values, next] });
          setDraft("");
        }}
      >
        <input
          className="setup-input"
          value={draft}
          placeholder="Add a tag"
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" size="1" variant="soft">
          Add
        </Button>
      </form>
      {category.id === "player" && (
        <RosterImport existing={values} onImport={(next) => onChange({ values: next })} />
      )}
    </GlassPanel>
  );
}

function AddCategory({ onAdd }: { onAdd: (label: string) => void }) {
  const [draft, setDraft] = useState("");

  return (
    <form
      className="setup-category-add"
      onSubmit={(event) => {
        event.preventDefault();
        const label = draft.trim();
        if (!label) return;
        onAdd(label);
        setDraft("");
      }}
    >
      <span className="setup-heading">Custom tag group</span>
      <div className="setup-add">
        <input
          className="setup-input"
          value={draft}
          placeholder="Group name, e.g. Shot type"
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button type="submit" size="1" variant="soft" disabled={!draft.trim()}>
          Add group
        </Button>
      </div>
    </form>
  );
}
