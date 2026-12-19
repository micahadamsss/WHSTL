import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@radix-ui/themes";
import { useAppearance, type ThemeId } from "../lib/appearance";
import { usePanelLayout, type PanelLayoutId } from "../lib/panelLayout";
import "./settings.css";

const NAME_KEY = "tagr.profileName";
const EMAIL_KEY = "tagr.profileEmail";

type SettingsTab = "guide" | "appearance" | "account" | "subscription";

function MenuIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

const TABS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  {
    id: "guide",
    label: "Tagging Guide",
    icon: (
      <MenuIcon>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </MenuIcon>
    ),
  },
  {
    id: "appearance",
    label: "Appearance",
    icon: (
      <MenuIcon>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
      </MenuIcon>
    ),
  },
  {
    id: "account",
    label: "Account",
    icon: (
      <MenuIcon>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </MenuIcon>
    ),
  },
  {
    id: "subscription",
    label: "Subscription",
    icon: (
      <MenuIcon>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </MenuIcon>
    ),
  },
];

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<SettingsTab>("guide");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="setup-dialog" role="presentation" onClick={onClose}>
      <div
        className="setup-dialog__card settings-dialog__card glass-panel"
        role="dialog"
        aria-label="Settings"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="glass-panel__inner">
          <div className="setup-dialog__top">
            <span className="section-label">Settings</span>
          </div>
          <div className="settings-dialog__layout">
            <div className="settings-nav" role="tablist" aria-label="Settings">
              {TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={
                    tab === item.id
                      ? "settings-nav__item settings-nav__item--on"
                      : "settings-nav__item"
                  }
                  onClick={() => setTab(item.id)}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
            <div className="settings-dialog__body">
              {tab === "guide" && <HowTo />}
              {tab === "appearance" && <Appearance />}
              {tab === "account" && <Account />}
              {tab === "subscription" && <Subscription />}
            </div>
          </div>
          <div className="setup-dialog__footer">
            <Button type="button" size="2" variant="solid" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

type GuideEntry = {
  title: string;
  body?: string;
  /** Add a GIF path here later. Leave unset until the clip is ready. */
  gif?: string;
};

const GUIDE_FOOTAGE: GuideEntry = {
  title: "Footage select",
  body: "Select your footage from a folder on your computer",
};

const GUIDE_SETUP: GuideEntry = {
  title: "Tagging setup",
};

const SETUP_TOPICS: GuideEntry[] = [
  { title: "Tag Groups", body: "Customize tags and tag groups" },
  { title: "Filename Structure", body: "Order the tags to create your filename structure" },
  { title: "Hotkeys", body: "Map tags to hotkeys for quick tagging" },
  { title: "Presets", body: "Save your customizations as presets" },
];

function GuideMedia({ gif }: { gif?: string }) {
  if (!gif) return null;
  return <img className="guide-media" src={gif} alt="" />;
}

function GuideBlock({ entry }: { entry: GuideEntry }) {
  return (
    <section className="guide-entry">
      <h3>{entry.title}</h3>
      {entry.body ? <p>{entry.body}</p> : null}
      <GuideMedia gif={entry.gif} />
    </section>
  );
}

function HowTo() {
  return (
    <div className="settings-page settings-page--guide">
      <h2>Tagging Guide</h2>
      <GuideBlock entry={GUIDE_FOOTAGE} />
      <GuideBlock entry={GUIDE_SETUP} />
      {SETUP_TOPICS.map((topic) => (
        <GuideBlock key={topic.title} entry={topic} />
      ))}
    </div>
  );
}

function Appearance() {
  const { theme, themes, setTheme } = useAppearance();
  const { layout, layouts, setLayout } = usePanelLayout();

  return (
    <div className="settings-page settings-page--appearance">
      <h2>Appearance</h2>
      <h3>Color theme</h3>
      <div className="appearance-grid appearance-grid--themes" role="listbox" aria-label="Color theme">
        {themes.map((item) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={theme === item.id}
            className={
              theme === item.id
                ? "appearance-card appearance-card--theme appearance-card--on"
                : "appearance-card appearance-card--theme"
            }
            onClick={() => setTheme(item.id as ThemeId)}
          >
            <span className="appearance-card__swatch" style={{ background: item.preview }} />
            <span className="appearance-card__name">{item.label}</span>
          </button>
        ))}
      </div>
      <h3>Panel layout</h3>
      <div className="appearance-grid appearance-grid--layouts" role="listbox" aria-label="Panel layout">
        {layouts.map((item) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={layout === item.id}
            className={
              layout === item.id
                ? "appearance-card appearance-card--layout appearance-card--on"
                : "appearance-card appearance-card--layout"
            }
            onClick={() => setLayout(item.id as PanelLayoutId)}
          >
            <span className="appearance-card__name">{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Account() {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? "");
  const [email, setEmail] = useState(() => localStorage.getItem(EMAIL_KEY) ?? "");
  const [saved, setSaved] = useState(false);

  return (
    <form
      className="settings-page"
      onSubmit={(event) => {
        event.preventDefault();
        localStorage.setItem(NAME_KEY, name.trim());
        localStorage.setItem(EMAIL_KEY, email.trim());
        setSaved(true);
      }}
    >
      <h2>Account</h2>
      <p>This name and email stay on this Mac. They aren’t sent anywhere.</p>
      <label className="settings-field">
        Name
        <input
          className="setup-input"
          value={name}
          autoComplete="name"
          onChange={(event) => {
            setName(event.target.value);
            setSaved(false);
          }}
        />
      </label>
      <label className="settings-field">
        Email
        <input
          className="setup-input"
          type="email"
          value={email}
          autoComplete="email"
          onChange={(event) => {
            setEmail(event.target.value);
            setSaved(false);
          }}
        />
      </label>
      <div className="settings-account__row">
        <Button type="submit" size="2" variant="solid">
          Save
        </Button>
        {saved && <span className="settings-note">Saved on this Mac</span>}
      </div>
    </form>
  );
}

function Subscription() {
  return (
    <div className="settings-page">
      <h2>Subscription</h2>
      <p className="settings-status">No subscription</p>
      <p>TAGR is unlocked on this Mac. There’s nothing to renew or manage yet.</p>
    </div>
  );
}
