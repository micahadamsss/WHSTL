import { useEffect, useState, type ReactNode } from "react";
import { Button, Switch } from "@radix-ui/themes";
import { useAppearance, type ThemeId } from "../lib/appearance";
import { proxyCacheGb, storeProxyCacheGb } from "../lib/proxyCache";
import { storeProxyPlayback, useProxyPlayback } from "../lib/proxyPlayback";
import "./settings.css";

const NAME_KEY = "tagr.profileName";
const EMAIL_KEY = "tagr.profileEmail";

type SettingsTab = "guide" | "appearance" | "playback" | "account" | "subscription";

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
    id: "playback",
    label: "Playback",
    icon: (
      <MenuIcon>
        <circle cx="12" cy="12" r="9" />
        <path d="M10 8.5v7l6-3.5z" />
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
              {tab === "playback" && <Playback />}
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

const GUIDE: { id: string; label: string; summary: string }[] = [
  {
    id: "footage",
    label: "Footage select",
    summary: "This is where a folder of clips comes into TAGR.",
  },
  {
    id: "setup",
    label: "Tagging setup",
    summary: "Presets, filename order, and the tag groups live here.",
  },
  {
    id: "player",
    label: "Player",
    summary: "Watch the selected clip, scrub it, and see the tags you apply.",
  },
  {
    id: "info",
    label: "Clip info",
    summary: "Details for the clip that is selected in the bin.",
  },
  {
    id: "bin",
    label: "Clip bin",
    summary: "Every clip in the folder, in the order you choose.",
  },
  {
    id: "filename",
    label: "Working filename",
    summary: "The tags for the selected clip, and the name they build.",
  },
];

function HowTo() {
  return (
    <div className="guide">
      <h2>Tagging Guide</h2>
      <ol className="guide-list">
        {GUIDE.map((item, index) => (
          <li key={item.id} className="guide-item">
            <div className="guide-item__head">
              <span className="guide-item__num">{String(index + 1).padStart(2, "0")}</span>
              <span className="guide-item__title">{item.label}</span>
            </div>
            <p className="guide-item__body">{item.summary}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Appearance() {
  const { theme, themes, setTheme } = useAppearance();

  return (
    <div className="settings-page">
      <h2>Appearance</h2>
      <p>Pick a scheme. Panels, type, and the background follow it, and the choice stays on this Mac.</p>
      <div className="appearance-grid" role="listbox" aria-label="Color scheme">
        {themes.map((item) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={theme === item.id}
            className={theme === item.id ? "appearance-card appearance-card--on" : "appearance-card"}
            onClick={() => setTheme(item.id as ThemeId)}
          >
            <span className="appearance-card__swatch" style={{ background: item.preview }} />
            <span className="appearance-card__name">{item.label}</span>
            <span className="appearance-card__note">{item.note}</span>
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

function Playback() {
  const proxyPlayback = useProxyPlayback();
  const [gigabytes, setGigabytes] = useState(() => String(proxyCacheGb()));
  const [saved, setSaved] = useState(false);

  return (
    <div className="settings-page">
      <h2>Playback</h2>
      <p>
        TAGR plays the clip you select from the camera file, so you can watch and tag
        right away. Scrubbing uses that same file.
      </p>
      <p>
        A proxy is a smaller copy of the clip, made so playback and scrubbing stay
        smooth. Building proxies is only necessary if you want buttery smooth playback.
        Leave proxy playback off to keep watching the original files. Turn it on and
        TAGR builds those copies in the background, then switches a clip over when its
        copy is ready.
      </p>
      <div className="settings-toggle">
        <div>
          <span className="settings-toggle__label">Proxy playback</span>
          <span className="settings-toggle__note">
            {proxyPlayback ? "On. Clips use proxies when they are ready." : "Off. Clips play the original files."}
          </span>
        </div>
        <Switch
          size="2"
          checked={proxyPlayback}
          aria-label="Proxy playback"
          onCheckedChange={(on) => {
            void storeProxyPlayback(on);
          }}
        />
      </div>
      <form
        className="settings-page"
        onSubmit={(event) => {
          event.preventDefault();
          const next = storeProxyCacheGb(Number(gigabytes));
          setGigabytes(String(next));
          setSaved(true);
        }}
      >
        <h3>Proxy files</h3>
        <p>
          Finished proxies are cache files stored on this Mac, separate from your
          camera footage. They stay until they pass the size below. The ones you
          haven’t played in the longest are deleted first. The clip you have open is
          kept.
        </p>
        <label className="settings-field">
          Proxy cache (GB)
          <input
            className="setup-input"
            type="number"
            min={1}
            max={500}
            step={1}
            value={gigabytes}
            onChange={(event) => {
              setGigabytes(event.target.value);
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
    </div>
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
