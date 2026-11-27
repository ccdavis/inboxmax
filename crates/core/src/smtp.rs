//! Submitting mail over SMTP, with the same public-address rule as IMAP so a
//! server cannot be pointed at the private network.

use crate::error::{AppError, AppResult};
use crate::imap_client::{MailCredentials, SmtpServer, resolve_public_addresses};
use lettre::transport::smtp::authentication::Credentials;
use lettre::transport::smtp::client::{Tls, TlsParameters};
use lettre::transport::smtp::extension::ClientId;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};
use std::net::Ipv4Addr;
use std::time::Duration;

const SMTP_TIMEOUT: Duration = Duration::from_secs(30);
/// SMTP over implicit TLS; every other port uses STARTTLS, which is required.
const IMPLICIT_TLS_PORT: u16 = 465;

/// Send `message` through the account's SMTP server, signing in with the
/// mailbox address and password.
pub async fn send(
    credentials: &MailCredentials,
    smtp: &SmtpServer,
    message: Message,
) -> AppResult<()> {
    let addresses = resolve_public_addresses(&smtp.host, smtp.port).await?;
    // Connect to a checked address, verifying the certificate for the host name.
    let parameters = TlsParameters::new(smtp.host.clone())
        .map_err(|e| AppError::Imap(format!("TLS setup failed: {e}")))?;
    let mut last_error = None;
    for address in addresses {
        let tls = if smtp.port == IMPLICIT_TLS_PORT {
            Tls::Wrapper(parameters.clone())
        } else {
            Tls::Required(parameters.clone())
        };
        let transport =
            AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(address.ip().to_string())
                .port(address.port())
                .tls(tls)
                .credentials(Credentials::new(
                    credentials.email.clone(),
                    credentials.password.clone(),
                ))
                // Not the machine's own name, which would go into every message's
                // Received header.
                .hello_name(ClientId::Ipv4(Ipv4Addr::LOCALHOST))
                .timeout(Some(SMTP_TIMEOUT))
                .build();
        match transport.send(message.clone()).await {
            Ok(_) => return Ok(()),
            // Only fall back to another resolved IP when we never got an SMTP
            // response (e.g., unreachable IPv6 on an IPv4-only network).
            Err(e) if !e.is_response() => last_error = Some(send_error(&e)),
            Err(e) => return Err(send_error(&e)),
        }
    }
    Err(last_error.unwrap_or_else(|| AppError::Imap("Sending failed".into())))
}

fn send_error(error: &lettre::transport::smtp::Error) -> AppError {
    let code = error.status().map(|code| code.to_string());
    match code.as_deref() {
        // Authentication required / too weak / credentials invalid.
        Some("530" | "534" | "535") => AppError::MailAuth(format!("sending was refused: {error}")),
        _ if error.is_permanent() => {
            AppError::BadRequest(format!("The mail server refused the message: {error}"))
        }
        _ => AppError::Imap(format!("Sending failed: {error}")),
    }
}
