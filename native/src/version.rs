//! SemVer precedence, for a release's tag and the installed version.

use std::cmp::Ordering;

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Part {
    Number(u64),
    Text(String),
}

/// A version as it ranks: build metadata is read and left out.
#[derive(Debug, PartialEq, Eq)]
pub struct Version {
    core: [u64; 3],
    pre: Option<Vec<Part>>,
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        let pre = match (&self.pre, &other.pre) {
            (None, None) => Ordering::Equal,
            (None, Some(_)) => Ordering::Greater,
            (Some(_), None) => Ordering::Less,
            (Some(a), Some(b)) => a.cmp(b),
        };
        self.core.cmp(&other.core).then(pre)
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn is_identifiers(text: &str) -> bool {
    !text.is_empty()
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
}

fn number(text: &str) -> Option<u64> {
    let digits = !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    digits.then(|| text.parse().ok()).flatten()
}

fn part(text: &str) -> Part {
    number(text).map_or_else(|| Part::Text(text.to_owned()), Part::Number)
}

fn core_of(text: &str) -> Option<[u64; 3]> {
    let mut numbers = text.split('.').map(number);
    let core = [numbers.next()??, numbers.next()??, numbers.next()??];
    numbers.next().is_none().then_some(core)
}

fn pre_of(text: Option<&str>) -> Option<Option<Vec<Part>>> {
    match text {
        None => Some(None),
        Some(pre) if is_identifiers(pre) => Some(Some(pre.split('.').map(part).collect())),
        Some(_) => None,
    }
}

/// `1.2.3`, with or without a `v`, a pre-release and build metadata; `None` for anything else.
pub fn parse(text: &str) -> Option<Version> {
    let text = text.trim();
    let text = text.strip_prefix('v').unwrap_or(text);
    let (text, build) = text
        .split_once('+')
        .map_or((text, None), |(t, b)| (t, Some(b)));
    if build.is_some_and(|b| !is_identifiers(b)) {
        return None;
    }
    let (core, pre) = text
        .split_once('-')
        .map_or((text, None), |(c, p)| (c, Some(p)));
    Some(Version {
        core: core_of(core)?,
        pre: pre_of(pre)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn below(a: &str, b: &str) -> bool {
        parse(a).unwrap() < parse(b).unwrap()
    }

    #[test]
    fn ranks_versions_as_semver_does() {
        let pairs = [
            ("1.2.0-beta.2", "1.2.0"),
            ("1.2.0-beta.2", "1.2.0-beta.10"),
            ("v1.9.9", "1.10.0"),
            ("1.0.0-1", "1.0.0-a"),
        ];
        assert!(pairs.iter().all(|(a, b)| below(a, b)));
        assert_eq!(parse("1.0.0+build.1"), parse(" v1.0.0 "));
    }

    #[test]
    fn reads_nothing_else_as_a_version() {
        let others = [
            "latest",
            "1.2",
            "1.2.3.4",
            "vv1.0.0",
            "1.0.0-",
            "1.0.0+",
            "1.0.0-a_b",
        ];
        assert!(others.iter().all(|t| parse(t).is_none()));
    }
}
