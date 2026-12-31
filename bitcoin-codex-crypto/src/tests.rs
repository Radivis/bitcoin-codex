// --- CryptoError unit tests (message shape and From impls) ---
// Argon2/KDF tests live in the bitcoin-codex-encryption crate.

mod error_tests {
    use crate::error::CryptoError;

    #[test]
    fn crypto_error_variants_display_expected_prefix() {
        assert!(
            CryptoError::Mnemonic("msg".into())
                .to_string()
                .contains("Mnemonic"),
            "Mnemonic variant must mention Mnemonic"
        );
        assert!(
            CryptoError::Descriptor("msg".into())
                .to_string()
                .contains("Descriptor"),
            "Descriptor variant must mention Descriptor"
        );
        assert!(
            CryptoError::Wallet("msg".into())
                .to_string()
                .contains("Wallet"),
            "Wallet variant must mention Wallet"
        );
        assert!(
            CryptoError::Blockchain("msg".into())
                .to_string()
                .contains("Blockchain"),
            "Blockchain variant must mention Blockchain"
        );
        assert!(
            CryptoError::Transaction("msg".into())
                .to_string()
                .contains("Transaction"),
            "Transaction variant must mention Transaction"
        );
        assert!(
            CryptoError::Serialization("msg".into())
                .to_string()
                .contains("Serialization"),
            "Serialization variant must mention Serialization"
        );
    }

    #[test]
    fn crypto_error_variants_include_inner_message() {
        let msg = "inner detail";
        let display_string = CryptoError::Blockchain(msg.to_string()).to_string();
        assert!(
            display_string.contains(msg),
            "Display must include inner message: {}",
            display_string
        );
    }

    #[test]
    fn crypto_error_from_serde_json_produces_serialization() {
        let bad_json = serde_json::from_str::<()>("{ invalid }").unwrap_err();
        let crypto_err: CryptoError = bad_json.into();
        let display_string = crypto_err.to_string();
        assert!(
            display_string.contains("Serialization"),
            "serde_json::Error must map to Serialization: {}",
            display_string
        );
    }

    #[test]
    fn crypto_error_code_maps_variants() {
        use crate::error::{
            CODE_BLOCKCHAIN, CODE_DESCRIPTOR, CODE_MNEMONIC, CODE_SERIALIZATION, CODE_TRANSACTION,
            CODE_WALLET, CryptoError,
        };

        assert_eq!(CryptoError::Mnemonic("x".into()).code(), CODE_MNEMONIC);
        assert_eq!(CryptoError::Descriptor("x".into()).code(), CODE_DESCRIPTOR);
        assert_eq!(CryptoError::Wallet("x".into()).code(), CODE_WALLET);
        assert_eq!(CryptoError::Blockchain("x".into()).code(), CODE_BLOCKCHAIN);
        assert_eq!(
            CryptoError::Transaction("x".into()).code(),
            CODE_TRANSACTION
        );
        assert_eq!(
            CryptoError::Serialization("x".into()).code(),
            CODE_SERIALIZATION
        );
        assert_eq!(
            CryptoError::SyncSuperseded("x".into()).code(),
            crate::error::CODE_SYNC_SUPERSEDED
        );
    }

    #[test]
    fn crypto_error_to_js_payload_shape() {
        use crate::error::{CryptoError, WasmCryptoErrorPayload};

        let error = CryptoError::Mnemonic("bad words".into());
        let payload = error.to_wasm_payload();
        let json = serde_json::to_string(&payload).expect("payload must serialize");
        let parsed: serde_json::Value =
            serde_json::from_str(&json).expect("payload must deserialize as JSON");
        assert_eq!(parsed["code"], "mnemonic");
        assert!(
            parsed["message"]
                .as_str()
                .unwrap_or_default()
                .contains("Mnemonic")
        );
        assert!(
            parsed["message"]
                .as_str()
                .unwrap_or_default()
                .contains("bad words")
        );

        let _typed: WasmCryptoErrorPayload = payload;
    }

    #[test]
    fn map_err_to_js_crypto_error_uses_code() {
        use crate::error::CryptoError;

        let error = CryptoError::Transaction("insufficient funds".into());
        let payload = error.to_wasm_payload();
        assert_eq!(payload.code, "transaction");
        assert!(payload.message.contains("Transaction"));
        assert!(payload.message.contains("insufficient funds"));
        // MapErrToJs -> JsValue shape is validated in wasm_boundary_tests; native tests gate code mapping.
    }
}

#[test]
fn crypto_crate_sources_declare_no_thread_local_wallet_state() {
    let crate_src_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut source_paths: Vec<_> = std::fs::read_dir(&crate_src_dir)
        .expect("read bitcoin-codex-crypto/src")
        .map(|entry| entry.expect("src entry").path())
        .filter(|path| {
            path.extension().and_then(|extension| extension.to_str()) == Some("rs")
                && path.file_name().and_then(|name| name.to_str()) != Some("tests.rs")
        })
        .collect();
    source_paths.sort();
    assert!(
        !source_paths.is_empty(),
        "bitcoin-codex-crypto/src must contain Rust sources"
    );

    for source_path in source_paths {
        let source_text = std::fs::read_to_string(&source_path).unwrap_or_else(|error| {
            panic!("read {}: {error}", source_path.display());
        });
        let source_name = source_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("unknown");
        assert!(
            !source_text.contains("thread_local!"),
            "{source_name} must keep committed wallet state on WalletSession, not in thread-locals"
        );
    }
}

#[test]
fn wasm_full_scan_wallet_runs_anchor_reconcile() {
    let wasm_boundary_source = include_str!("lib.rs");
    let full_scan_start = wasm_boundary_source
        .find("pub async fn full_scan_wallet(")
        .expect("WASM WalletSession::full_scan_wallet");
    let after_full_scan = &wasm_boundary_source[full_scan_start..];
    let full_scan_end = after_full_scan
        .find("\n    }\n}")
        .expect("end of WASM WalletSession impl");
    let full_scan_body = &after_full_scan[..full_scan_end];
    assert!(
        full_scan_body.contains("apply_esplora_anchor_reconcile_passes_on_wallet"),
        "WASM full_scan_wallet must run Esplora anchor reconcile"
    );
}

#[test]
fn no_active_wallet_message_names_the_committed_session() {
    assert_eq!(
        crate::error::MSG_NO_ACTIVE_WALLET,
        "No active wallet. Load a committed wallet session first."
    );
}

#[test]
fn scan_apply_is_current_only_when_generation_matches() {
    assert!(crate::sync::scan_apply_is_current(3, 3));
    assert!(!crate::sync::scan_apply_is_current(3, 4));
}
