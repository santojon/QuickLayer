//! One GET over HTTPS, its redirects handed back rather than followed.

use std::io::{self, Read};
use std::time::Duration;

/// What a GET answered.
pub struct Answer {
    pub status: u16,
    pub location: Option<String>,
    pub body: Box<dyn Read + Send>,
}

/// Why a GET got no answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fault {
    TimedOut,
    Network,
}

/// How long a GET may take: in all, and for each lookup, connection or read.
#[derive(Clone, Copy)]
pub struct Times {
    pub whole: Duration,
    pub each: Duration,
}

pub trait Web: Send + Sync {
    fn get(&self, url: &str, accept: &str, times: Times) -> Result<Answer, Fault>;
}

/// The network, through a verified TLS connection.
pub struct Https(ureq::Agent);

impl Default for Https {
    fn default() -> Self {
        let config = ureq::Agent::config_builder()
            .https_only(true)
            .max_redirects(0)
            .http_status_as_error(false)
            .proxy(None)
            .user_agent("QuickLayer")
            .build();
        Self(config.into())
    }
}

/// A read cut short by its time limit, apart from one the network broke.
pub fn fault_of(error: &io::Error) -> Fault {
    match error.kind() {
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock => Fault::TimedOut,
        _ => Fault::Network,
    }
}

fn failed(error: ureq::Error) -> Fault {
    match error {
        ureq::Error::Timeout(_) => Fault::TimedOut,
        ureq::Error::Io(e) => fault_of(&e),
        _ => Fault::Network,
    }
}

struct Body(ureq::BodyReader<'static>);

impl Read for Body {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.0.read(buf)
    }
}

impl Web for Https {
    fn get(&self, url: &str, accept: &str, times: Times) -> Result<Answer, Fault> {
        let response = (self.0.get(url).header("Accept", accept).config())
            .timeout_global(Some(times.whole))
            .timeout_resolve(Some(times.each))
            .timeout_connect(Some(times.each))
            .timeout_per_read(Some(times.each))
            .build()
            .call()
            .map_err(failed)?;
        let location = response.headers().get("location");
        let location = location.and_then(|l| l.to_str().ok()).map(str::to_owned);
        Ok(Answer {
            status: response.status().as_u16(),
            location,
            body: Box::new(Body(response.into_body().into_reader())),
        })
    }
}
