import { useState } from "react";
import { Button } from "@radix-ui/themes";
import {
  checkoutLicense,
  loadLicense,
  loginLicense,
  logoutLicense,
  refreshLicense,
  releaseSeat,
  signupLicense,
  teamSeatPrice,
  type LicenseStatus,
} from "../lib/license";
import "./license.css";

export function LicenseGate({ status }: { status: LicenseStatus }) {
  if (!status.signedIn) return <LoginCard />;
  if (status.seatLimitReached) return <SeatCard status={status} />;
  return <PaywallCard status={status} />;
}

function LoginCard() {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="license-gate">
      <form
        className="license-card glass-panel"
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          const run =
            mode === "signup"
              ? signupLicense(name, email, password)
              : loginLicense(email, password);
          void run.catch((err: unknown) => {
            setError(err instanceof Error ? err.message : String(err));
          });
        }}
      >
        <div className="glass-panel__inner">
          <h1>{mode === "signup" ? "Start TAGR" : "Sign in"}</h1>
          <p>One login covers two Macs. The first 7 days are free, with no card.</p>
          {mode === "signup" && (
            <label>
              Name
              <input className="setup-input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          <label>
            Email
            <input
              className="setup-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              className="setup-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="license-error">{error}</p>}
          <Button type="submit" size="2" variant="solid">
            {mode === "signup" ? "Start 7-day trial" : "Sign in"}
          </Button>
          <button
            type="button"
            className="license-link"
            onClick={() => setMode(mode === "signup" ? "login" : "signup")}
          >
            {mode === "signup" ? "Already have an account? Sign in" : "Need an account? Start a trial"}
          </button>
        </div>
      </form>
    </div>
  );
}

function SeatCard({ status }: { status: LicenseStatus }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="license-gate">
      <div className="license-card glass-panel">
        <div className="glass-panel__inner">
          <h1>Two Macs are already signed in</h1>
          <p>TAGR allows two Macs on one login. Sign one out to use this Mac.</p>
          <ul className="license-seats">
            {status.seats.map((seat) => (
              <li key={seat.id}>
                <span>{seat.name}</span>
                <Button
                  type="button"
                  size="1"
                  variant="soft"
                  onClick={() => {
                    setError(null);
                    void releaseSeat(seat.id).catch((err: unknown) => {
                      setError(err instanceof Error ? err.message : String(err));
                    });
                  }}
                >
                  Sign out
                </Button>
              </li>
            ))}
          </ul>
          {error && <p className="license-error">{error}</p>}
          <Button type="button" size="2" variant="soft" color="gray" onClick={() => void logoutLicense()}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

function PaywallCard({ status }: { status: LicenseStatus }) {
  const [error, setError] = useState<string | null>(null);
  const users = status.team?.members.length ?? 1;
  const pay = (plan: "monthly" | "yearly") => {
    setError(null);
    void checkoutLicense(plan)
      .then(async (result) => {
        if (result.url) window.open(result.url, "_blank");
        await refreshLicense();
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  };

  return (
    <div className="license-gate">
      <div className="license-card glass-panel">
        <div className="glass-panel__inner">
          <h1>Trial ended</h1>
          <p>TAGR stays locked until payment succeeds.</p>
          <p>
            ${teamSeatPrice(users, false).toFixed(2)}/month or ${teamSeatPrice(users, true).toFixed(2)}
            /year
            {users > 2 ? " with the team discount" : ""}.
          </p>
          {status.mode === "local" && (
            <p>Stripe keys are not configured, so this Mac uses a local test payment.</p>
          )}
          {error && <p className="license-error">{error}</p>}
          <div className="license-actions">
            <Button type="button" size="2" variant="solid" onClick={() => pay("monthly")}>
              Pay monthly
            </Button>
            <Button type="button" size="2" variant="soft" onClick={() => pay("yearly")}>
              Pay yearly
            </Button>
            <Button type="button" size="2" variant="soft" color="gray" onClick={() => void loadLicense()}>
              Check again
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
