use std::io::IsTerminal;
use std::process::ExitCode;
use std::sync::Arc;

use postwhere_api::credentials::Credentials;
use postwhere_api::linkedin::{LinkedIn, LinkedInAdapter};
use postwhere_api::mastodon::{Mastodon, MastodonAdapter};
use postwhere_api::runs::PUBLISH_LIMIT;
use postwhere_api::threads::{Threads, ThreadsAdapter};
use postwhere_worker::poller::Poller;
use postwhere_worker::providers::Providers;
use postwhere_worker::publication::Publication;
use postwhere_worker::{Error, refresher, register};
use restate_sdk::prelude::*;
use sqlx::postgres::PgPoolOptions;
use tokio::net::TcpListener;
use tokio::signal::unix::{SignalKind, signal};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with_ansi(std::io::stdout().is_terminal())
        .init();
    // reqwest is built without a TLS provider, as in API, so the image does
    // not compile aws-lc.
    rustls::crypto::ring::default_provider()
        .install_default()
        .expect("no other TLS provider is installed");

    let result = match std::env::args().nth(1).as_deref() {
        None | Some("serve") => serve().await,
        Some("register") => register_worker().await,
        Some("health") => health().await,
        Some(other) => {
            Err(format!("unknown command {other:?}; expected serve, register, or health").into())
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!("{error}");
            ExitCode::FAILURE
        }
    }
}

async fn serve() -> Result<(), Error> {
    let db = PgPoolOptions::new()
        .connect(&required("DATABASE_URL")?)
        .await?;
    let credentials = Arc::new(Credentials::from_hex(&required("CREDENTIALS_KEY")?)?);
    let poller = Poller::new(db.clone(), required("RESTATE_INGRESS_URL")?)?;
    let host = std::env::var("LISTEN_HOST").unwrap_or_else(|_| "0.0.0.0".into());
    let listener = TcpListener::bind((host.as_str(), port()?)).await?;
    let providers = Arc::new(Providers {
        mastodon: MastodonAdapter {
            db: db.clone(),
            credentials: credentials.clone(),
            mastodon: Mastodon::https(),
            limit: PUBLISH_LIMIT,
        },
        threads: ThreadsAdapter {
            db: db.clone(),
            credentials: credentials.clone(),
            threads: Threads::meta(None),
            limit: PUBLISH_LIMIT,
        },
        linkedin: LinkedInAdapter {
            db: db.clone(),
            credentials,
            linkedin: LinkedIn::live(None, None),
            limit: PUBLISH_LIMIT,
        },
    });
    let endpoint = Endpoint::builder()
        .bind(Publication {
            db,
            adapter: providers.clone(),
        })
        .build();
    tokio::select! {
        () = HttpServer::new(endpoint).serve_with_cancel(listener, shutdown()) => {}
        () = poller.run() => {}
        () = refresher::run(&providers.threads, &providers.linkedin) => {}
    }
    Ok(())
}

fn port() -> Result<u16, Error> {
    Ok(std::env::var("PORT").map_or(Ok(9080), |port| port.parse())?)
}

// The endpoint speaks HTTP/2 only, and it logs a warning for every connection
// that closes before sending a request, so a bare TCP check would fill the log.
async fn health() -> Result<(), Error> {
    reqwest::Client::builder()
        .http2_prior_knowledge()
        .build()?
        .get(format!("http://127.0.0.1:{}/health", port()?))
        .send()
        .await?
        .error_for_status()?;
    Ok(())
}

async fn register_worker() -> Result<(), Error> {
    register(&required("RESTATE_ADMIN_URL")?, &required("WORKER_URL")?).await
}

// Docker stops a container with SIGTERM, which a process running as PID 1
// otherwise ignores until Docker kills it. The SDK's own listen_and_serve stops
// only on Ctrl-C.
async fn shutdown() {
    let mut terminate = signal(SignalKind::terminate()).expect("SIGTERM handler installs");
    tokio::select! {
        _ = terminate.recv() => {}
        _ = tokio::signal::ctrl_c() => {}
    }
}

fn required(name: &str) -> Result<String, Error> {
    std::env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("{name} is not set. See apps/worker/.env.schema.").into())
}
