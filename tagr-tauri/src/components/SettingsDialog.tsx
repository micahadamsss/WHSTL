import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@radix-ui/themes";
import { useAppearance, type ThemeId } from "../lib/appearance";
import { usePanelLayout, type PanelLayoutId } from "../lib/panelLayout";
import { useLicense } from "../hooks/useLicense";
import {
  acceptTeam,
  checkoutLicense,
  createTeam,
  inviteTeam,
  logoutLicense,
  refreshLicense,
  teamSeatPrice,
} from "../lib/license";
import "./settings.css";

type SettingsTab = "guide" | "appearance" | "account" | "subscription" | "team";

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
  {
    id: "team",
    label: "Team",
    icon: (
      <MenuIcon>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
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
              {tab === "team" && <Team />}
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
  const license = useLicense();
  return (
    <div className="settings-page">
      <h2>Account</h2>
      <p>
        {license?.signedIn
          ? `${license.name || "Signed in"} · ${license.email}`
          : "Sign in to use TAGR."}
      </p>
      <p>One login covers two Macs.</p>
      {license?.seats.map((seat) => (
        <p key={seat.id}>
          {seat.name}
          {seat.thisMac ? " · this Mac" : ""}
        </p>
      ))}
      <Button type="button" size="2" variant="soft" onClick={() => void logoutLicense()}>
        Sign out this Mac
      </Button>
    </div>
  );
}

function Subscription() {
  const license = useLicense();
  const users = license?.team?.members.length ?? 1;
  const trialEnds = license?.trialEndsMs ? new Date(license.trialEndsMs).toLocaleString() : null;
  return (
    <div className="settings-page">
      <h2>Subscription</h2>
      <p className="settings-status">
        {license?.paid
          ? `Paid · ${license.plan ?? "subscription"}`
          : license?.trialActive
            ? "7-day trial"
            : "Locked"}
      </p>
      {license?.trialActive && trialEnds && <p>Trial ends {trialEnds}. No card is needed for the trial.</p>}
      <p>
        ${teamSeatPrice(users, false).toFixed(2)}/month or ${teamSeatPrice(users, true).toFixed(2)}/year.
        The first two team members pay full price. Each additional member is 10% off.
      </p>
      {license?.mode === "local" && (
        <p>Stripe and Keygen keys are not configured. This Mac is using the local test path.</p>
      )}
      <div className="settings-account__row">
        <Button
          type="button"
          size="2"
          variant="solid"
          onClick={() =>
            void checkoutLicense("monthly").then(async (result) => {
              if (result.url) window.open(result.url, "_blank");
              await refreshLicense();
            })
          }
        >
          Pay monthly
        </Button>
        <Button
          type="button"
          size="2"
          variant="soft"
          onClick={() =>
            void checkoutLicense("yearly").then(async (result) => {
              if (result.url) window.open(result.url, "_blank");
              await refreshLicense();
            })
          }
        >
          Pay yearly
        </Button>
      </div>
    </div>
  );
}

function Team() {
  const license = useLicense();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="settings-page">
      <h2>Team</h2>
      <p>Teams live in TAGR. Personal presets stay personal. Shared presets are available to every member.</p>
      {license?.mode === "local" && (
        <p>Invite email is stored on this Mac until TAGR_SMTP_URL and TAGR_INVITE_FROM_EMAIL are set.</p>
      )}
      {license?.pendingInvites.map((invite) => (
        <div key={invite.teamId} className="settings-account__row">
          <p>
            {invite.from} invited you to {invite.teamName}.
          </p>
          <Button type="button" size="1" variant="solid" onClick={() => void acceptTeam(invite.teamId)}>
            Accept
          </Button>
        </div>
      ))}
      {!license?.team ? (
        <form
          className="settings-page"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            void createTeam(name).catch((err: unknown) => {
              setError(err instanceof Error ? err.message : String(err));
            });
          }}
        >
          <label className="settings-field">
            Team name
            <input className="setup-input" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <Button type="submit" size="2" variant="solid">
            Create team
          </Button>
        </form>
      ) : (
        <>
          <p>
            {license.team.name} · {license.team.members.length} member
            {license.team.members.length === 1 ? "" : "s"}
          </p>
          {license.team.members.map((member) => (
            <p key={member}>{member}</p>
          ))}
          {license.team.invites.map((invite) => (
            <p key={invite.email}>Invite pending: {invite.email}</p>
          ))}
          <form
            className="settings-page"
            onSubmit={(event) => {
              event.preventDefault();
              setError(null);
              void inviteTeam(email)
                .then(() => setEmail(""))
                .catch((err: unknown) => {
                  setError(err instanceof Error ? err.message : String(err));
                });
            }}
          >
            <label className="settings-field">
              Invite by email
              <input
                className="setup-input"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <Button type="submit" size="2" variant="solid">
              Send invite
            </Button>
          </form>
        </>
      )}
      {error && <p>{error}</p>}
    </div>
  );
}
