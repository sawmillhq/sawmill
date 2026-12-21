//! Small helpers several modules share.

use std::time::{SystemTime, UNIX_EPOCH};

/// Milliseconds since the Unix epoch.
pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Seconds since the Unix epoch, as commits and an agent's records have
/// their times.
pub fn now_secs() -> i64 {
    (now_ms() / 1000) as i64
}

/// `bytes` random bytes as hex: twice as many digits.
pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).expect("the system has randomness");
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

/// Make aws-lc-rs the TLS provider of every HTTPS request: ours and the
/// updater's. The updater's dependencies build in ring too, and the updater
/// installs it unless a provider is installed already, so call this before
/// anything connects. Calling it again changes nothing.
pub fn install_tls_provider() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
}

#[cfg(test)]
mod tests {
    use rustls::NamedGroup;
    use rustls::crypto::CryptoProvider;

    #[test]
    fn tls_prefers_post_quantum_key_exchange() {
        super::install_tls_provider();
        super::install_tls_provider();
        let provider = CryptoProvider::get_default().unwrap();
        let first = provider.kx_groups.first().unwrap().name();
        assert_eq!(first, NamedGroup::X25519MLKEM768);
    }
}
