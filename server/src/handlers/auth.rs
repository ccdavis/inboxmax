use crate::AppState;
use crate::error::{AppError, AppResult};
use crate::session::{self, UserSession};
use argon2::password_hash::SaltString;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::Json;
use axum::extract::State;
use axum_extra::extract::cookie::{Cookie, CookieJar};
use inboxmax_core::ConnectedAccount;
use inboxmax_core::account::normalize_email;
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

const SESSION_COOKIE: &str = "inboxmax_session";
const DEVICE_COOKIE: &str = "inboxmax_device";
const MIN_PASSWORD_CHARS: usize = 8;
const MAX_PASSWORD_CHARS: usize = 256;
const MAX_DISPLAY_NAME_CHARS: usize = 100;

/// Verified when an email has no account, so sign-in takes the same time
/// whether or not the account exists.
static DUMMY_PASSWORD_HASH: LazyLock<String> = LazyLock::new(|| {
    Argon2::default()
        .hash_password(
            b"inboxmax-dummy-password",
            &SaltString::generate(&mut OsRng),
        )
        .expect("hashing a constant password cannot fail")
        .to_string()
});

// ---------- Request / Response types ----------

#[derive(Deserialize)]
pub struct RegisterRequest {
    pub email: String,
    pub password: String,
    pub display_name: Option<String>,
}

#[derive(Serialize)]
pub struct UserResponse {
    pub user_id: String,
    pub email: String,
    pub display_name: Option<String>,
}

#[derive(Deserialize)]
pub struct SignInRequest {
    pub email: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct StatusResponse {
    pub logged_in: bool,
    pub email: Option<String>,
    pub user: Option<UserResponse>,
}

// ---------- Handlers ----------

/// POST /api/register — create an app account
pub async fn register(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(req): Json<RegisterRequest>,
) -> AppResult<(CookieJar, Json<UserResponse>)> {
    let email = normalize_email(&req.email)?;
    if req.password.is_empty() {
        return Err(AppError::BadRequest(
            "Email and password are required".into(),
        ));
    }
    let password_chars = req.password.chars().count();
    if password_chars < MIN_PASSWORD_CHARS {
        return Err(AppError::BadRequest(format!(
            "Password must be at least {MIN_PASSWORD_CHARS} characters"
        )));
    }
    if password_chars > MAX_PASSWORD_CHARS {
        return Err(AppError::BadRequest(format!(
            "Password must be at most {MAX_PASSWORD_CHARS} characters"
        )));
    }

    let display_name = req
        .display_name
        .as_deref()
        .map(|s| {
            s.chars()
                .filter(|c| !c.is_control())
                .collect::<String>()
                .trim()
                .to_string()
        })
        .filter(|s| !s.is_empty());
    if let Some(name) = &display_name
        && name.chars().count() > MAX_DISPLAY_NAME_CHARS
    {
        return Err(AppError::BadRequest(format!(
            "Display name must be at most {MAX_DISPLAY_NAME_CHARS} characters"
        )));
    }

    // Fast duplicate check before running Argon2 (INSERT OR IGNORE below still
    // guards against concurrent registrations).
    let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM users WHERE email = ?")
        .bind(&email)
        .fetch_optional(&state.db)
        .await?;
    if exists.is_some() {
        return Err(AppError::Conflict(
            "An account with this email already exists".into(),
        ));
    }

    // Hash password off the async worker threads.
    let password = req.password;
    let password_hash = tokio::task::spawn_blocking(move || {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|h| h.to_string())
            .map_err(|e| AppError::Internal(anyhow::anyhow!("Password hash error: {e}")))
    })
    .await
    .map_err(|e| AppError::Internal(anyhow::anyhow!("Password hash task failed: {e}")))??;

    let user_id = uuid::Uuid::new_v4().to_string();

    // Atomic insert — use INSERT OR IGNORE + check rows affected to avoid TOCTOU race
    let result = sqlx::query(
        "INSERT OR IGNORE INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)",
    )
    .bind(&user_id)
    .bind(&email)
    .bind(&password_hash)
    .bind(&display_name)
    .execute(&state.db)
    .await?;

    if result.rows_affected() == 0 {
        return Err(AppError::Conflict(
            "An account with this email already exists".into(),
        ));
    }

    let user = UserSession {
        user_id: user_id.clone(),
        email: email.clone(),
        display_name: display_name.clone(),
    };
    let jar = issue_session(&state, jar, user).await?;

    Ok((
        jar,
        Json(UserResponse {
            user_id,
            email,
            display_name,
        }),
    ))
}

/// POST /api/signin — sign in with app credentials
pub async fn signin(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(req): Json<SignInRequest>,
) -> AppResult<(CookieJar, Json<UserResponse>)> {
    let email = normalize_email(&req.email).map_err(|_| AppError::InvalidCredentials)?;
    let limiter_key = format!("signin:{email}");
    let _attempt = state.limiter.begin_attempt(&limiter_key)?;

    if req.password.chars().count() > MAX_PASSWORD_CHARS {
        // A password over MAX_PASSWORD_CHARS can never match a registered user.
        // Do not insert new limiter keys here so bogus emails cannot flood the
        // limiter table on the fast path.
        return Err(AppError::InvalidCredentials);
    }

    let row: Option<(String, String, Option<String>)> =
        sqlx::query_as("SELECT id, password_hash, display_name FROM users WHERE email = ?")
            .bind(&email)
            .fetch_optional(&state.db)
            .await?;

    let stored_hash = row
        .as_ref()
        .map_or_else(|| DUMMY_PASSWORD_HASH.clone(), |(_, hash, _)| hash.clone());
    let password = req.password;
    let password_ok = tokio::task::spawn_blocking(move || {
        let parsed_hash = PasswordHash::new(&stored_hash)
            .map_err(|e| AppError::Internal(anyhow::anyhow!("Hash parse error: {e}")))?;
        Ok::<bool, AppError>(
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed_hash)
                .is_ok(),
        )
    })
    .await
    .map_err(|e| AppError::Internal(anyhow::anyhow!("Password verify task failed: {e}")))??;

    let Some((user_id, _, display_name)) = row.filter(|_| password_ok) else {
        state.limiter.record_failure(&limiter_key);
        return Err(AppError::InvalidCredentials);
    };
    state.limiter.reset(&limiter_key);

    let user = UserSession {
        user_id: user_id.clone(),
        email: email.clone(),
        display_name: display_name.clone(),
    };
    let jar = issue_session(&state, jar, user).await?;

    Ok((
        jar,
        Json(UserResponse {
            user_id,
            email,
            display_name,
        }),
    ))
}

/// POST /api/signout — clear device cookie + session
pub async fn signout(
    State(state): State<AppState>,
    jar: CookieJar,
) -> AppResult<(CookieJar, Json<serde_json::Value>)> {
    // Remove device token from DB
    if let Some(cookie) = jar.get(DEVICE_COOKIE) {
        session::delete_device_token(&state.db, cookie.value()).await?;
    }
    // Remove in-memory session
    if let Some(cookie) = jar.get(SESSION_COOKIE) {
        state.sessions.remove(cookie.value()).await;
    }

    let jar = jar
        .remove(removal_cookie(DEVICE_COOKIE))
        .remove(removal_cookie(SESSION_COOKIE));
    Ok((jar, Json(serde_json::json!({ "ok": true }))))
}

/// GET /api/me — get current user info
pub async fn me(State(state): State<AppState>, jar: CookieJar) -> AppResult<Json<UserResponse>> {
    let user = require_user(&state, &jar).await?;
    Ok(Json(UserResponse {
        user_id: user.user_id,
        email: user.email,
        display_name: user.display_name,
    }))
}

/// GET /api/auth/status — whether a user is signed in
pub async fn status(
    State(state): State<AppState>,
    jar: CookieJar,
) -> AppResult<Json<StatusResponse>> {
    let user = get_user_from_jar(&state, &jar).await?;
    Ok(Json(StatusResponse {
        logged_in: user.is_some(),
        email: user.as_ref().map(|u| u.email.clone()),
        user: user.map(|u| UserResponse {
            user_id: u.user_id,
            email: u.email,
            display_name: u.display_name,
        }),
    }))
}

// ---------- Helpers (used by other handlers) ----------

/// Get the app user from cookies (checks in-memory session first, then device token).
/// Never inserts an untrusted client-supplied session cookie into the store.
pub async fn get_user_from_jar(
    state: &AppState,
    jar: &CookieJar,
) -> AppResult<Option<UserSession>> {
    if let Some(cookie) = jar.get(SESSION_COOKIE)
        && let Some(user) = state.sessions.get_user(cookie.value()).await
    {
        return Ok(Some(user));
    }
    if let Some(cookie) = jar.get(DEVICE_COOKIE) {
        return Ok(session::validate_device_token(&state.db, cookie.value()).await?);
    }
    Ok(None)
}

/// Require a signed-in user or return Unauthorized.
pub async fn require_user(state: &AppState, jar: &CookieJar) -> AppResult<UserSession> {
    get_user_from_jar(state, jar)
        .await?
        .ok_or(AppError::Unauthorized)
}

/// The session token from the cookie, if any.
pub fn session_token(jar: &CookieJar) -> Option<String> {
    jar.get(SESSION_COOKIE).map(|c| c.value().to_string())
}

/// Reuse the browser's session token if it already belongs to `user`, or mint
/// a fresh server-generated session token bound to `user`.
pub async fn ensure_user_session(
    state: &AppState,
    jar: CookieJar,
    user: &UserSession,
) -> (CookieJar, String) {
    if let Some(token) = session_token(&jar)
        && state
            .sessions
            .get_user(&token)
            .await
            .is_some_and(|existing| existing.user_id == user.user_id)
    {
        return (jar, token);
    }
    let token = uuid::Uuid::new_v4().to_string();
    state.sessions.set_user(&token, user.clone()).await;
    (jar.add(auth_cookie(SESSION_COOKIE, token.clone())), token)
}

/// Require that `account_id` is connected in a signed-in user's session, or
/// return Unauthorized so the client can ask to reconnect.
pub async fn require_account(
    state: &AppState,
    jar: &CookieJar,
    account_id: &str,
) -> AppResult<ConnectedAccount> {
    require_user_and_account(state, jar, account_id)
        .await
        .map(|(_, account)| account)
}

/// The signed-in user and one of the mailboxes connected in this session.
pub async fn require_user_and_account(
    state: &AppState,
    jar: &CookieJar,
    account_id: &str,
) -> AppResult<(UserSession, ConnectedAccount)> {
    let token = session_token(jar).ok_or(AppError::Unauthorized)?;
    state
        .sessions
        .get_user_and_account(&token, account_id)
        .await
        .ok_or(AppError::Unauthorized)
}

// ---------- Utility ----------

fn max_age_30_days() -> time::Duration {
    time::Duration::days(30)
}

fn cookies_secure() -> bool {
    std::env::var("COOKIE_SECURE")
        .map(|value| {
            !matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "" | "0" | "false" | "no"
            )
        })
        .unwrap_or(false)
}

fn auth_cookie(name: &'static str, value: String) -> Cookie<'static> {
    Cookie::build((name, value))
        .path("/")
        .http_only(true)
        .secure(cookies_secure())
        .max_age(max_age_30_days())
        .same_site(axum_extra::extract::cookie::SameSite::Lax)
        .build()
}

fn removal_cookie(name: &'static str) -> Cookie<'static> {
    Cookie::build(name)
        .path("/")
        .http_only(true)
        .secure(cookies_secure())
        .same_site(axum_extra::extract::cookie::SameSite::Lax)
        .build()
}

async fn issue_session(
    state: &AppState,
    jar: CookieJar,
    user: UserSession,
) -> AppResult<CookieJar> {
    if let Some(previous) = jar.get(SESSION_COOKIE) {
        state.sessions.remove(previous.value()).await;
    }
    if let Some(previous_device) = jar.get(DEVICE_COOKIE) {
        session::delete_device_token(&state.db, previous_device.value()).await?;
    }

    // Keep nine existing devices, then add this one as the guaranteed tenth.
    session::cleanup_device_tokens(&state.db, &user.user_id, 9).await?;
    let device_token = session::create_device_token(&state.db, &user.user_id).await?;
    let session_token = uuid::Uuid::new_v4().to_string();
    state.sessions.set_user(&session_token, user).await;

    Ok(jar
        .add(auth_cookie(DEVICE_COOKIE, device_token))
        .add(auth_cookie(SESSION_COOKIE, session_token)))
}
