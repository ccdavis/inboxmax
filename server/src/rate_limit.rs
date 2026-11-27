use crate::error::{AppError, AppResult};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const DEFAULT_MAX_FAILURES: u32 = 10;
const DEFAULT_WINDOW: Duration = Duration::from_secs(15 * 60);
const MAX_TRACKED_KEYS: usize = 10_000;

/// Counts failed password attempts per key (an account or user) in a fixed
/// window, so credentials cannot be guessed at full speed. Also tracks
/// in-flight attempts so concurrent bursts cannot bypass the limit.
#[derive(Clone)]
pub struct AttemptLimiter {
    state: Arc<Mutex<LimiterState>>,
    max_failures: u32,
    window: Duration,
}

#[derive(Default)]
struct LimiterState {
    windows: HashMap<String, Window>,
    in_flight: HashMap<String, u32>,
}

struct Window {
    started: Instant,
    failures: u32,
}

/// Holds an in-flight attempt slot for `key` until dropped.
pub struct AttemptGuard {
    state: Arc<Mutex<LimiterState>>,
    key: String,
}

impl Drop for AttemptGuard {
    fn drop(&mut self) {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(count) = state.in_flight.get_mut(&self.key) {
            *count = count.saturating_sub(1);
            if *count == 0 {
                state.in_flight.remove(&self.key);
            }
        }
    }
}

impl AttemptLimiter {
    pub fn new() -> Self {
        Self::with_limits(DEFAULT_MAX_FAILURES, DEFAULT_WINDOW)
    }

    pub fn with_limits(max_failures: u32, window: Duration) -> Self {
        Self {
            state: Arc::new(Mutex::new(LimiterState::default())),
            max_failures: max_failures.max(1),
            window,
        }
    }

    /// Reject the attempt if `key` has used up its failures for this window.
    pub fn check(&self, key: &str) -> AppResult<()> {
        let state = self.state.lock().expect("limiter lock poisoned");
        let active_failures = state
            .windows
            .get(key)
            .filter(|w| w.started.elapsed() < self.window)
            .map_or(0, |w| w.failures);
        let in_flight = state.in_flight.get(key).copied().unwrap_or(0);
        if active_failures.saturating_add(in_flight) >= self.max_failures {
            return Err(AppError::TooManyRequests);
        }
        Ok(())
    }

    /// Check the limit and reserve an in-flight slot so concurrent attempts
    /// cannot race past `max_failures`.
    pub fn begin_attempt(&self, key: &str) -> AppResult<AttemptGuard> {
        let mut state = self.state.lock().expect("limiter lock poisoned");
        let active_failures = state
            .windows
            .get(key)
            .filter(|w| w.started.elapsed() < self.window)
            .map_or(0, |w| w.failures);
        let in_flight = state.in_flight.get(key).copied().unwrap_or(0);
        if active_failures.saturating_add(in_flight) >= self.max_failures {
            return Err(AppError::TooManyRequests);
        }
        *state.in_flight.entry(key.to_string()).or_insert(0) += 1;
        Ok(AttemptGuard {
            state: self.state.clone(),
            key: key.to_string(),
        })
    }

    pub fn record_failure(&self, key: &str) {
        let mut state = self.state.lock().expect("limiter lock poisoned");
        let windows = &mut state.windows;
        if windows.len() >= MAX_TRACKED_KEYS && !windows.contains_key(key) {
            windows.retain(|_, w| w.started.elapsed() < self.window);
            if windows.len() >= MAX_TRACKED_KEYS {
                // Prefer evicting an unlocked window so spraying bogus keys
                // cannot wipe out active lockouts.
                let victim = windows
                    .iter()
                    .filter(|(_, w)| w.failures < self.max_failures)
                    .min_by_key(|(_, w)| w.started)
                    .or_else(|| windows.iter().min_by_key(|(_, w)| w.started))
                    .map(|(k, _)| k.clone());
                if let Some(victim) = victim {
                    windows.remove(&victim);
                }
            }
        }
        let window = windows.entry(key.to_string()).or_insert(Window {
            started: Instant::now(),
            failures: 0,
        });
        if window.started.elapsed() >= self.window {
            window.started = Instant::now();
            window.failures = 0;
        }
        window.failures += 1;
    }

    /// Forget failures after a successful attempt.
    pub fn reset(&self, key: &str) {
        self.state
            .lock()
            .expect("limiter lock poisoned")
            .windows
            .remove(key);
    }
}

impl Default for AttemptLimiter {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::AttemptLimiter;
    use std::time::Duration;

    #[test]
    fn blocks_after_the_failure_limit_until_reset() {
        let limiter = AttemptLimiter::with_limits(2, Duration::from_secs(60));
        limiter.record_failure("a");
        assert!(limiter.check("a").is_ok());
        limiter.record_failure("a");
        assert!(limiter.check("a").is_err());
        assert!(limiter.check("b").is_ok(), "keys are independent");
        limiter.reset("a");
        assert!(limiter.check("a").is_ok());
    }

    #[test]
    fn failures_expire_with_the_window() {
        let limiter = AttemptLimiter::with_limits(1, Duration::ZERO);
        limiter.record_failure("a");
        assert!(limiter.check("a").is_ok());
    }
}
