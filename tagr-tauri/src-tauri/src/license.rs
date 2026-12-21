//! Account, trial, seats, Stripe checkout, Keygen machines, and in-app teams.
//! Secret keys stay in the environment. When they are missing, TAGR uses a local test store.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const TRIAL_MS: u64 = 7 * 24 * 60 * 60 * 1000;
const SEAT_LIMIT: usize = 2;
const MONTHLY_CENTS: i64 = 1299;
const YEARLY_CENTS: i64 = 12900;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Machine {
    id: String,
    name: String,
    fingerprint: String,
    last_seen_ms: u64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    name: String,
    salt: String,
    password_hash: String,
    trial_started_ms: u64,
    paid: bool,
    plan: Option<String>,
    machines: Vec<Machine>,
    team_id: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Invite {
    email: String,
    from: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamPreset {
    pub id: String,
    pub name: String,
    pub setup: serde_json::Value,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Team {
    id: String,
    name: String,
    owner: String,
    members: Vec<String>,
    invites: Vec<Invite>,
    presets: Vec<TeamPreset>,
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Store {
    accounts: HashMap<String, Account>,
    session_email: Option<String>,
    teams: HashMap<String, Team>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Seat {
    id: String,
    name: String,
    fingerprint: String,
    this_mac: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamView {
    id: String,
    name: String,
    owner: String,
    members: Vec<String>,
    invites: Vec<Invite>,
    presets: Vec<TeamPreset>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseStatus {
    mode: String,
    signed_in: bool,
    email: Option<String>,
    name: Option<String>,
    trial_ends_ms: Option<u64>,
    trial_active: bool,
    locked: bool,
    paid: bool,
    plan: Option<String>,
    seats: Vec<Seat>,
    seat_limit_reached: bool,
    team: Option<TeamView>,
    pending_invites: Vec<PendingInvite>,
    missing_secrets: Vec<String>,
    monthly_cents: i64,
    yearly_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingInvite {
    team_id: String,
    team_name: String,
    from: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutResult {
    mode: String,
    url: Option<String>,
    paid: bool,
    message: String,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("license.json"))
}

fn load_store(app: &AppHandle) -> Result<Store, String> {
    let path = store_path(app)?;
    if !path.is_file() {
        return Ok(Store::default());
    }
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

fn save_store(app: &AppHandle, store: &Store) -> Result<(), String> {
    let path = store_path(app)?;
    let raw = serde_json::to_string_pretty(store).map_err(|e| e.to_string())?;
    fs::write(path, raw).map_err(|e| e.to_string())
}

fn env_set(name: &str) -> bool {
    std::env::var(name).map(|v| !v.trim().is_empty()).unwrap_or(false)
}

fn missing_secrets() -> Vec<String> {
    [
        "STRIPE_SECRET_KEY",
        "STRIPE_PUBLISHABLE_KEY",
        "STRIPE_WEBHOOK_SECRET",
        "STRIPE_PRICE_MONTHLY",
        "STRIPE_PRICE_YEARLY",
        "STRIPE_PRICE_MONTHLY_TEAM",
        "STRIPE_PRICE_YEARLY_TEAM",
        "KEYGEN_ACCOUNT_ID",
        "KEYGEN_PRODUCT_ID",
        "KEYGEN_POLICY_ID",
        "KEYGEN_API_TOKEN",
        "KEYGEN_PUBLIC_KEY",
        "TAGR_LICENSE_API",
        "TAGR_INVITE_FROM_EMAIL",
        "TAGR_SMTP_URL",
    ]
    .into_iter()
    .filter(|name| !env_set(name))
    .map(|name| name.to_string())
    .collect()
}

fn live_ready() -> bool {
    env_set("STRIPE_SECRET_KEY")
        && env_set("STRIPE_PRICE_MONTHLY")
        && env_set("STRIPE_PRICE_YEARLY")
        && env_set("KEYGEN_ACCOUNT_ID")
        && env_set("KEYGEN_API_TOKEN")
        && env_set("KEYGEN_POLICY_ID")
}

fn hash_password(salt: &str, password: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(password.as_bytes());
    hex::encode(hasher.finalize())
}

fn machine_fingerprint() -> String {
    let output = Command::new("ioreg")
        .args(["-rd1", "-c", "IOPlatformExpertDevice"])
        .output();
    if let Ok(output) = output {
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            if let Some(rest) = line.split("IOPlatformUUID").nth(1) {
                if let Some(uuid) = rest.split('"').nth(1) {
                    if !uuid.is_empty() {
                        return uuid.to_string();
                    }
                }
            }
        }
    }
    hostname()
}

fn hostname() -> String {
    Command::new("scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "This Mac".into())
}

fn normalize_email(email: &str) -> String {
    email.trim().to_lowercase()
}

fn trial_ends(account: &Account) -> u64 {
    account.trial_started_ms.saturating_add(TRIAL_MS)
}

fn account_locked(account: &Account) -> bool {
    !account.paid && now_ms() >= trial_ends(account)
}

fn this_machine() -> Machine {
    let fingerprint = machine_fingerprint();
    Machine {
        id: fingerprint.clone(),
        name: hostname(),
        fingerprint,
        last_seen_ms: now_ms(),
    }
}

fn seat_views(account: &Account) -> Vec<Seat> {
    let mine = machine_fingerprint();
    account
        .machines
        .iter()
        .map(|machine| Seat {
            id: machine.id.clone(),
            name: machine.name.clone(),
            fingerprint: machine.fingerprint.clone(),
            this_mac: machine.fingerprint == mine,
        })
        .collect()
}

fn pending_for(store: &Store, email: &str) -> Vec<PendingInvite> {
    store
        .teams
        .values()
        .flat_map(|team| {
            team.invites.iter().filter(move |invite| invite.email == email).map(|invite| {
                PendingInvite {
                    team_id: team.id.clone(),
                    team_name: team.name.clone(),
                    from: invite.from.clone(),
                }
            })
        })
        .collect()
}

fn team_view(team: &Team) -> TeamView {
    TeamView {
        id: team.id.clone(),
        name: team.name.clone(),
        owner: team.owner.clone(),
        members: team.members.clone(),
        invites: team.invites.clone(),
        presets: team.presets.clone(),
    }
}

fn status_from(store: &Store) -> LicenseStatus {
    let missing = missing_secrets();
    let mode = if live_ready() { "live" } else { "local" }.to_string();
    let Some(email) = store.session_email.clone() else {
        return LicenseStatus {
            mode,
            signed_in: false,
            email: None,
            name: None,
            trial_ends_ms: None,
            trial_active: false,
            locked: true,
            paid: false,
            plan: None,
            seats: Vec::new(),
            seat_limit_reached: false,
            team: None,
            pending_invites: Vec::new(),
            missing_secrets: missing,
            monthly_cents: MONTHLY_CENTS,
            yearly_cents: YEARLY_CENTS,
        };
    };
    let Some(account) = store.accounts.get(&email) else {
        return status_from(&Store {
            session_email: None,
            ..store.clone()
        });
    };
    let mine = machine_fingerprint();
    let on_seat = account.machines.iter().any(|m| m.fingerprint == mine);
    let seat_limit_reached = !on_seat && account.machines.len() >= SEAT_LIMIT;
    let trial_active = !account.paid && now_ms() < trial_ends(account);
    let locked = seat_limit_reached || account_locked(account);
    let team = account
        .team_id
        .as_ref()
        .and_then(|id| store.teams.get(id))
        .map(team_view);
    LicenseStatus {
        mode,
        signed_in: true,
        email: Some(email.clone()),
        name: Some(account.name.clone()),
        trial_ends_ms: Some(trial_ends(account)),
        trial_active,
        locked,
        paid: account.paid,
        plan: account.plan.clone(),
        seats: seat_views(account),
        seat_limit_reached,
        team,
        pending_invites: pending_for(store, &email),
        missing_secrets: missing,
        monthly_cents: MONTHLY_CENTS,
        yearly_cents: YEARLY_CENTS,
    }
}

fn activate_seat(account: &mut Account) -> Result<(), String> {
    let machine = this_machine();
    if let Some(existing) = account
        .machines
        .iter_mut()
        .find(|item| item.fingerprint == machine.fingerprint)
    {
        existing.name = machine.name;
        existing.last_seen_ms = machine.last_seen_ms;
        return Ok(());
    }
    if account.machines.len() >= SEAT_LIMIT {
        return Err("seat-limit".into());
    }
    account.machines.push(machine);
    Ok(())
}

fn require_account<'a>(store: &'a mut Store) -> Result<(String, &'a mut Account), String> {
    let email = store
        .session_email
        .clone()
        .ok_or_else(|| "Sign in first.".to_string())?;
    let account = store
        .accounts
        .get_mut(&email)
        .ok_or_else(|| "Sign in first.".to_string())?;
    Ok((email, account))
}

#[tauri::command]
pub fn license_status(app: AppHandle) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    if let Some(email) = store.session_email.clone() {
        if let Some(account) = store.accounts.get_mut(&email) {
            let _ = activate_seat(account);
            save_store(&app, &store)?;
        }
    }
    Ok(status_from(&store))
}

#[tauri::command]
pub fn license_signup(
    app: AppHandle,
    name: String,
    email: String,
    password: String,
) -> Result<LicenseStatus, String> {
    let email = normalize_email(&email);
    if email.is_empty() || password.len() < 8 {
        return Err("Use an email and a password of at least 8 characters.".into());
    }
    let mut store = load_store(&app)?;
    if store.accounts.contains_key(&email) {
        return Err("That email already has an account. Sign in instead.".into());
    }
    let salt = format!("{}-{}", machine_fingerprint(), now_ms());
    let mut account = Account {
        name: name.trim().to_string(),
        password_hash: hash_password(&salt, &password),
        salt,
        trial_started_ms: now_ms(),
        paid: false,
        plan: None,
        machines: Vec::new(),
        team_id: None,
    };
    activate_seat(&mut account)?;
    store.accounts.insert(email.clone(), account);
    store.session_email = Some(email.clone());
    save_store(&app, &store)?;
    if live_ready() {
        keygen_activate(&email)?;
    }
    Ok(status_from(&store))
}

#[tauri::command]
pub fn license_login(app: AppHandle, email: String, password: String) -> Result<LicenseStatus, String> {
    let email = normalize_email(&email);
    let mut store = load_store(&app)?;
    let account = store
        .accounts
        .get(&email)
        .ok_or_else(|| "No account for that email.".to_string())?;
    if account.password_hash != hash_password(&account.salt, &password) {
        return Err("Email or password is wrong.".into());
    }
    store.session_email = Some(email.clone());
    if let Some(account) = store.accounts.get_mut(&email) {
        if activate_seat(account).is_err() {
            save_store(&app, &store)?;
            return Ok(status_from(&store));
        }
    }
    save_store(&app, &store)?;
    if live_ready() {
        keygen_activate(&email)?;
    }
    Ok(status_from(&store))
}

#[tauri::command]
pub fn license_logout(app: AppHandle) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    if let Some(email) = store.session_email.clone() {
        let fingerprint = machine_fingerprint();
        if let Some(account) = store.accounts.get_mut(&email) {
            account.machines.retain(|machine| machine.fingerprint != fingerprint);
        }
    }
    store.session_email = None;
    save_store(&app, &store)?;
    Ok(status_from(&store))
}

#[tauri::command]
pub fn license_release_seat(app: AppHandle, seat_id: String) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    let (_, account) = require_account(&mut store)?;
    account.machines.retain(|machine| machine.id != seat_id);
    let _ = activate_seat(account);
    save_store(&app, &store)?;
    Ok(status_from(&store))
}

fn price_id(plan: &str) -> Option<String> {
    let key = if plan == "yearly" {
        "STRIPE_PRICE_YEARLY"
    } else {
        "STRIPE_PRICE_MONTHLY"
    };
    std::env::var(key).ok().filter(|v| !v.trim().is_empty())
}

fn team_price_id(plan: &str) -> Option<String> {
    let key = if plan == "yearly" {
        "STRIPE_PRICE_YEARLY_TEAM"
    } else {
        "STRIPE_PRICE_MONTHLY_TEAM"
    };
    std::env::var(key).ok().filter(|v| !v.trim().is_empty())
}

fn stripe_checkout(email: &str, plan: &str, quantity: u32) -> Result<String, String> {
    let secret = std::env::var("STRIPE_SECRET_KEY").map_err(|_| "STRIPE_SECRET_KEY is missing.".to_string())?;
    let price = price_id(plan).ok_or_else(|| "Stripe price id is missing.".to_string())?;
    let full = quantity.min(2).max(1);
    let discounted = quantity.saturating_sub(2);
    let team_price = if discounted > 0 {
        Some(team_price_id(plan).ok_or_else(|| {
            if plan == "yearly" {
                "STRIPE_PRICE_YEARLY_TEAM is missing.".to_string()
            } else {
                "STRIPE_PRICE_MONTHLY_TEAM is missing.".to_string()
            }
        })?)
    } else {
        None
    };
    let full_qty = full.to_string();
    let discounted_qty = discounted.to_string();
    let mut form = vec![
        ("mode", "subscription".to_string()),
        ("success_url", "https://tagr.local/paid".to_string()),
        ("cancel_url", "https://tagr.local/cancel".to_string()),
        ("customer_email", email.to_string()),
        ("line_items[0][price]", price),
        ("line_items[0][quantity]", full_qty),
        ("subscription_data[trial_period_days]", "0".to_string()),
    ];
    if let Some(team_price) = team_price {
        form.push(("line_items[1][price]", team_price));
        form.push(("line_items[1][quantity]", discounted_qty));
    }
    let client = reqwest::blocking::Client::new();
    let response = client
        .post("https://api.stripe.com/v1/checkout/sessions")
        .basic_auth(secret, Some(""))
        .form(&form)
        .send()
        .map_err(|e| e.to_string())?;
    let body: serde_json::Value = response.json().map_err(|e| e.to_string())?;
    body.get("url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| {
            body.get("error")
                .and_then(|e| e.get("message"))
                .and_then(|m| m.as_str())
                .unwrap_or("Stripe checkout failed.")
                .to_string()
        })
}

fn stripe_paid(email: &str) -> Result<bool, String> {
    let secret = std::env::var("STRIPE_SECRET_KEY").map_err(|_| "STRIPE_SECRET_KEY is missing.".to_string())?;
    let client = reqwest::blocking::Client::new();
    let customers: serde_json::Value = client
        .get("https://api.stripe.com/v1/customers")
        .basic_auth(&secret, Some(""))
        .query(&[("email", email), ("limit", "1")])
        .send()
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())?;
    let Some(customer) = customers
        .get("data")
        .and_then(|d| d.as_array())
        .and_then(|rows| rows.first())
        .and_then(|row| row.get("id"))
        .and_then(|id| id.as_str())
    else {
        return Ok(false);
    };
    let subs: serde_json::Value = client
        .get("https://api.stripe.com/v1/subscriptions")
        .basic_auth(secret, Some(""))
        .query(&[("customer", customer), ("status", "active"), ("limit", "1")])
        .send()
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())?;
    Ok(subs
        .get("data")
        .and_then(|d| d.as_array())
        .map(|rows| !rows.is_empty())
        .unwrap_or(false))
}

#[tauri::command]
pub fn license_checkout(app: AppHandle, plan: String, seats: Option<u32>) -> Result<CheckoutResult, String> {
    let plan = if plan == "yearly" { "yearly" } else { "monthly" }.to_string();
    let quantity = seats.unwrap_or_else(|| team_member_count(&app)).max(1);
    let mut store = load_store(&app)?;
    let (email, _) = require_account(&mut store)?;
    if live_ready() {
        let url = stripe_checkout(&email, &plan, quantity)?;
        return Ok(CheckoutResult {
            mode: "live".into(),
            url: Some(url),
            paid: false,
            message: "Finish payment in Stripe, then return to TAGR.".into(),
        });
    }
    if let Some(account) = store.accounts.get_mut(&email) {
        account.paid = true;
        account.plan = Some(plan);
    }
    save_store(&app, &store)?;
    Ok(CheckoutResult {
        mode: "local".into(),
        url: None,
        paid: true,
        message: "Local test payment recorded. Stripe keys are not configured.".into(),
    })
}

#[tauri::command]
pub fn license_refresh(app: AppHandle) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    if live_ready() {
        if let Some(email) = store.session_email.clone() {
            if stripe_paid(&email)? {
                if let Some(account) = store.accounts.get_mut(&email) {
                    account.paid = true;
                }
                save_store(&app, &store)?;
            }
        }
    }
    license_status(app)
}

fn new_id(prefix: &str) -> String {
    format!("{prefix}-{}", now_ms())
}

#[tauri::command]
pub fn team_create(app: AppHandle, name: String) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    let (email, _) = require_account(&mut store)?;
    if store
        .accounts
        .get(&email)
        .and_then(|account| account.team_id.clone())
        .is_some()
    {
        return Err("This account is already on a team.".into());
    }
    let id = new_id("team");
    let team = Team {
        id: id.clone(),
        name: name.trim().to_string(),
        owner: email.clone(),
        members: vec![email.clone()],
        invites: Vec::new(),
        presets: Vec::new(),
    };
    store.teams.insert(id.clone(), team);
    if let Some(account) = store.accounts.get_mut(&email) {
        account.team_id = Some(id);
    }
    save_store(&app, &store)?;
    Ok(status_from(&store))
}

#[tauri::command]
pub fn team_invite(app: AppHandle, email: String) -> Result<LicenseStatus, String> {
    let invite_email = normalize_email(&email);
    let mut store = load_store(&app)?;
    let (owner, _) = require_account(&mut store)?;
    let team_id = store
        .accounts
        .get(&owner)
        .and_then(|account| account.team_id.clone())
        .ok_or_else(|| "Create a team first.".to_string())?;
    let team = store
        .teams
        .get_mut(&team_id)
        .ok_or_else(|| "Team not found.".to_string())?;
    if team.owner != owner {
        return Err("Only the team owner can invite.".into());
    }
    if invite_email.is_empty() {
        return Err("Enter an email to invite.".into());
    }
    if !team.members.iter().any(|member| member == &invite_email)
        && !team.invites.iter().any(|invite| invite.email == invite_email)
    {
        team.invites.push(Invite {
            email: invite_email,
            from: owner,
        });
    }
    save_store(&app, &store)?;
    Ok(status_from(&store))
}

#[tauri::command]
pub fn team_accept(app: AppHandle, team_id: String) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    let (email, _) = require_account(&mut store)?;
    {
        let team = store
            .teams
            .get_mut(&team_id)
            .ok_or_else(|| "Team not found.".to_string())?;
        if !team.invites.iter().any(|invite| invite.email == email) {
            return Err("No invite for this account.".into());
        }
        team.invites.retain(|invite| invite.email != email);
        if !team.members.iter().any(|member| member == &email) {
            team.members.push(email.clone());
        }
    }
    if let Some(account) = store.accounts.get_mut(&email) {
        account.team_id = Some(team_id);
    }
    save_store(&app, &store)?;
    Ok(status_from(&store))
}

#[tauri::command]
pub fn team_save_preset(
    app: AppHandle,
    id: Option<String>,
    name: String,
    setup: serde_json::Value,
) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    let (email, _) = require_account(&mut store)?;
    let team_id = store
        .accounts
        .get(&email)
        .and_then(|account| account.team_id.clone())
        .ok_or_else(|| "Join a team to share presets.".to_string())?;
    let team = store
        .teams
        .get_mut(&team_id)
        .ok_or_else(|| "Team not found.".to_string())?;
    let preset_id = id.unwrap_or_else(|| new_id("team-preset"));
    if let Some(existing) = team.presets.iter_mut().find(|preset| preset.id == preset_id) {
        existing.name = name;
        existing.setup = setup;
    } else {
        team.presets.push(TeamPreset {
            id: preset_id,
            name,
            setup,
        });
    }
    save_store(&app, &store)?;
    Ok(status_from(&store))
}

#[tauri::command]
pub fn team_delete_preset(app: AppHandle, id: String) -> Result<LicenseStatus, String> {
    let mut store = load_store(&app)?;
    let (email, _) = require_account(&mut store)?;
    let team_id = store
        .accounts
        .get(&email)
        .and_then(|account| account.team_id.clone())
        .ok_or_else(|| "Join a team to share presets.".to_string())?;
    let team = store
        .teams
        .get_mut(&team_id)
        .ok_or_else(|| "Team not found.".to_string())?;
    team.presets.retain(|preset| preset.id != id);
    save_store(&app, &store)?;
    Ok(status_from(&store))
}

fn keygen_headers(token: &str) -> reqwest::header::HeaderMap {
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        reqwest::header::AUTHORIZATION,
        format!("Bearer {token}").parse().unwrap(),
    );
    headers.insert(
        reqwest::header::ACCEPT,
        "application/vnd.api+json".parse().unwrap(),
    );
    headers.insert(
        reqwest::header::CONTENT_TYPE,
        "application/vnd.api+json".parse().unwrap(),
    );
    headers
}

fn keygen_activate(email: &str) -> Result<(), String> {
    let account = std::env::var("KEYGEN_ACCOUNT_ID").map_err(|_| "KEYGEN_ACCOUNT_ID is missing.".to_string())?;
    let token = std::env::var("KEYGEN_API_TOKEN").map_err(|_| "KEYGEN_API_TOKEN is missing.".to_string())?;
    let policy = std::env::var("KEYGEN_POLICY_ID").map_err(|_| "KEYGEN_POLICY_ID is missing.".to_string())?;
    let client = reqwest::blocking::Client::new();
    let headers = keygen_headers(&token);
    let fingerprint = machine_fingerprint();
    let licenses: serde_json::Value = client
        .get(format!("https://api.keygen.sh/v1/accounts/{account}/licenses"))
        .headers(headers.clone())
        .query(&[("limit", "100")])
        .send()
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())?;
    let license_id = licenses
        .get("data")
        .and_then(|d| d.as_array())
        .and_then(|rows| {
            rows.iter().find_map(|row| {
                let name = row
                    .pointer("/attributes/name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                if name == email {
                    row.get("id").and_then(|id| id.as_str()).map(|s| s.to_string())
                } else {
                    None
                }
            })
        });
    let license_id = if let Some(id) = license_id {
        id
    } else {
        let created: serde_json::Value = client
            .post(format!("https://api.keygen.sh/v1/accounts/{account}/licenses"))
            .headers(headers.clone())
            .json(&serde_json::json!({
                "data": {
                    "type": "licenses",
                    "attributes": { "name": email },
                    "relationships": {
                        "policy": { "data": { "type": "policies", "id": policy } }
                    }
                }
            }))
            .send()
            .map_err(|e| e.to_string())?
            .json()
            .map_err(|e| e.to_string())?;
        created
            .pointer("/data/id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                created
                    .pointer("/errors/0/detail")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Keygen could not create a license.")
                    .to_string()
            })?
            .to_string()
    };
    let activated = client
        .post(format!("https://api.keygen.sh/v1/accounts/{account}/machines"))
        .headers(headers)
        .json(&serde_json::json!({
            "data": {
                "type": "machines",
                "attributes": {
                    "fingerprint": fingerprint,
                    "name": hostname(),
                    "platform": "macOS"
                },
                "relationships": {
                    "license": { "data": { "type": "licenses", "id": license_id } }
                }
            }
        }))
        .send()
        .map_err(|e| e.to_string())?;
    if activated.status().is_success() {
        return Ok(());
    }
    let body: serde_json::Value = activated.json().unwrap_or(serde_json::json!({}));
    let detail = body
        .pointer("/errors/0/detail")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if detail.to_lowercase().contains("already") {
        return Ok(());
    }
    if detail.to_lowercase().contains("limit") || detail.to_lowercase().contains("maximum") {
        return Err("seat-limit".into());
    }
    Err(if detail.is_empty() {
        "Keygen machine activation failed.".into()
    } else {
        detail.to_string()
    })
}

pub fn team_member_count(app: &AppHandle) -> u32 {
    let Ok(store) = load_store(app) else {
        return 1;
    };
    let Some(email) = store.session_email else {
        return 1;
    };
    store
        .accounts
        .get(&email)
        .and_then(|account| account.team_id.as_ref())
        .and_then(|id| store.teams.get(id))
        .map(|team| team.members.len() as u32)
        .unwrap_or(1)
}
