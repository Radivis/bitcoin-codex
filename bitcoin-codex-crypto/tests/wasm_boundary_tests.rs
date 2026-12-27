use wasm_bindgen::JsValue;
use wasm_bindgen_test::*;

wasm_bindgen_test_configure!(run_in_browser);

use bitcoin_codex_crypto::{
    WalletSession, changeset_with_synthetic_confirmed_receive, create_wallet_without_activating,
    derive_descriptors, generate_mnemonic, validate_mnemonic,
};

const TESTNET: &str = "testnet";
const TAPROOT: &str = "taproot";
const SEGWIT: &str = "segwit";
const INVALID_ESPLORA_URL: &str = "http://localhost:99999";
const FULL_SCAN_STOP_GAP: usize = 20;
const FUNDED_SESSION_SATS: u64 = 50_000;
const OTHER_FUNDED_SESSION_SATS: u64 = 20_000;

fn wasm_error_code(error: &JsValue) -> String {
    js_sys::Reflect::get(error, &JsValue::from_str("code"))
        .ok()
        .and_then(|value| value.as_string())
        .unwrap_or_default()
}

fn wasm_error_message(error: &JsValue) -> String {
    js_sys::Reflect::get(error, &JsValue::from_str("message"))
        .ok()
        .and_then(|value| value.as_string())
        .unwrap_or_default()
}

fn js_string_field(object: &JsValue, field_name: &str) -> String {
    js_sys::Reflect::get(object, &JsValue::from_str(field_name))
        .ok()
        .and_then(|value| value.as_string())
        .unwrap_or_else(|| panic!("missing string field {field_name}"))
}

fn descriptor_strings(descriptors: &JsValue) -> (String, String) {
    (
        js_string_field(descriptors, "external_descriptor"),
        js_string_field(descriptors, "internal_descriptor"),
    )
}

fn balance_total_sats(balance: &JsValue) -> f64 {
    js_sys::Reflect::get(balance, &JsValue::from_str("total_sats"))
        .expect("missing total_sats")
        .as_f64()
        .expect("total_sats number")
}

fn session_total_sats(wallet_session: &WalletSession) -> f64 {
    balance_total_sats(&wallet_session.get_balance().expect("session balance"))
}

fn session_changeset(wallet_session: &WalletSession) -> String {
    wallet_session
        .export_changeset()
        .expect("session changeset")
}

fn create_testnet_session(address_type: &str) -> WalletSession {
    let mnemonic = generate_mnemonic(12).expect("generate_mnemonic failed");
    WalletSession::create_from_mnemonic(&mnemonic, TESTNET, address_type, 0)
        .expect("create session from mnemonic")
}

fn open_empty_chain_session(address_type: &str) -> WalletSession {
    let mnemonic = generate_mnemonic(12).expect("generate_mnemonic failed");
    let descriptors =
        derive_descriptors(&mnemonic, TESTNET, address_type, 0).expect("derive failed");
    let (external, internal) = descriptor_strings(&descriptors);
    WalletSession::new(&external, &internal, TESTNET, "{}", true).expect("open wallet session")
}

fn open_funded_session(address_type: &str, amount_sats: u64) -> WalletSession {
    let mnemonic = generate_mnemonic(12).expect("generate_mnemonic failed");
    let created_wallet = create_wallet_without_activating(&mnemonic, TESTNET, address_type, 0)
        .expect("create_wallet_without_activating failed");
    let (external, internal) = descriptor_strings(&created_wallet);
    let funded_changeset = changeset_with_synthetic_confirmed_receive(
        &external,
        &internal,
        TESTNET,
        &js_string_field(&created_wallet, "changeset_json"),
        amount_sats,
    )
    .expect("fund changeset");
    WalletSession::new(&external, &internal, TESTNET, &funded_changeset, false)
        .expect("open funded session")
}

#[wasm_bindgen_test]
fn generate_mnemonic_returns_12_words_via_wasm() {
    let mnemonic = generate_mnemonic(12).expect("should succeed");
    let word_count = mnemonic.split_whitespace().count();
    assert_eq!(word_count, 12);
}

#[wasm_bindgen_test]
fn generate_mnemonic_returns_24_words_via_wasm() {
    let mnemonic = generate_mnemonic(24).expect("should succeed");
    let word_count = mnemonic.split_whitespace().count();
    assert_eq!(word_count, 24);
}

#[wasm_bindgen_test]
fn generate_mnemonic_rejects_invalid_word_count() {
    let result = generate_mnemonic(13);
    assert!(result.is_err(), "word count 13 should be rejected");
    let error = result.unwrap_err();
    assert_eq!(wasm_error_code(&error), "mnemonic");
    assert!(
        wasm_error_message(&error).contains("Mnemonic"),
        "message should mention Mnemonic, got: {}",
        wasm_error_message(&error)
    );
}

#[wasm_bindgen_test]
fn wallet_session_get_balance_on_empty_chain() {
    let wallet_session = open_empty_chain_session(TAPROOT);
    let balance = wallet_session.get_balance().expect("session get_balance");
    let confirmed = js_sys::Reflect::get(&balance, &JsValue::from_str("confirmed_sats"))
        .expect("missing confirmed_sats");
    assert_eq!(confirmed.as_f64().unwrap(), 0.0);
}

#[wasm_bindgen_test]
async fn wallet_session_sync_is_callable() {
    let wallet_session = open_empty_chain_session(TAPROOT);
    let result = wallet_session.sync_wallet(INVALID_ESPLORA_URL).await;
    assert!(
        result.is_err(),
        "session sync_wallet with bad URL should return an error, not panic"
    );
}

#[wasm_bindgen_test]
async fn wallet_session_full_scan_is_callable() {
    let wallet_session = open_empty_chain_session(TAPROOT);
    let result = wallet_session
        .full_scan_wallet(INVALID_ESPLORA_URL, FULL_SCAN_STOP_GAP)
        .await;
    assert!(
        result.is_err(),
        "session full_scan_wallet with bad URL should return an error, not panic"
    );
}

#[wasm_bindgen_test]
async fn wallet_session_sync_and_export_leave_other_session_unchanged() {
    let committed_session = open_funded_session(TAPROOT, FUNDED_SESSION_SATS);
    let committed_changeset_before = session_changeset(&committed_session);

    let sidecar_session = open_empty_chain_session(SEGWIT);
    assert_ne!(
        session_changeset(&sidecar_session),
        committed_changeset_before,
        "sidecar export should belong to the sidecar session"
    );
    let sync_result = sidecar_session.sync_wallet(INVALID_ESPLORA_URL).await;
    assert!(
        sync_result.is_err(),
        "sidecar sync with bad URL should fail without touching the other session"
    );
    drop(sidecar_session);

    assert_eq!(
        session_changeset(&committed_session),
        committed_changeset_before
    );
    assert_eq!(
        session_total_sats(&committed_session),
        FUNDED_SESSION_SATS as f64
    );
}

#[wasm_bindgen_test]
async fn wallet_session_full_scan_and_export_leave_other_session_unchanged() {
    let committed_session = open_funded_session(TAPROOT, FUNDED_SESSION_SATS);
    let committed_changeset_before = session_changeset(&committed_session);

    let sidecar_session = open_empty_chain_session(SEGWIT);
    let full_scan_result = sidecar_session
        .full_scan_wallet(INVALID_ESPLORA_URL, FULL_SCAN_STOP_GAP)
        .await;
    assert!(
        full_scan_result.is_err(),
        "sidecar full scan with bad URL should fail without touching the other session"
    );
    drop(sidecar_session);

    assert_eq!(
        session_changeset(&committed_session),
        committed_changeset_before
    );
    assert_eq!(
        session_total_sats(&committed_session),
        FUNDED_SESSION_SATS as f64
    );
}

#[wasm_bindgen_test]
fn validate_mnemonic_accepts_valid_via_wasm() {
    let mnemonic = generate_mnemonic(12).expect("generate failed");
    let is_valid = validate_mnemonic(&mnemonic).expect("validate failed");
    assert!(is_valid);
}

#[wasm_bindgen_test]
fn validate_mnemonic_rejects_invalid_via_wasm() {
    let is_valid =
        validate_mnemonic("foo bar baz qux quux corge grault garply waldo fred plugh xyzzy")
            .expect("validate should not error for garbage input");
    assert!(!is_valid);
}

#[wasm_bindgen_test]
fn derive_descriptors_returns_valid_jsvalue() {
    let mnemonic = generate_mnemonic(12).expect("generate failed");
    let result = derive_descriptors(&mnemonic, "testnet", "taproot", 0).expect("derive failed");

    let json_compatible_serializer = serde_wasm_bindgen::Serializer::json_compatible();
    let _ = json_compatible_serializer;

    let external = js_sys::Reflect::get(&result, &JsValue::from_str("external_descriptor"))
        .expect("missing 'external_descriptor' field");
    let internal = js_sys::Reflect::get(&result, &JsValue::from_str("internal_descriptor"))
        .expect("missing 'internal_descriptor' field");

    assert!(external.is_string(), "external should be a string");
    assert!(internal.is_string(), "internal should be a string");

    let ext_str = external.as_string().unwrap();
    let int_str = internal.as_string().unwrap();
    assert!(
        !ext_str.is_empty(),
        "external descriptor should not be empty"
    );
    assert!(
        !int_str.is_empty(),
        "internal descriptor should not be empty"
    );
}

#[wasm_bindgen_test]
fn create_wallet_without_activating_returns_serialized_result() {
    let mnemonic = generate_mnemonic(12).expect("generate_mnemonic failed");
    let result = create_wallet_without_activating(&mnemonic, TESTNET, TAPROOT, 0)
        .expect("create_wallet_without_activating failed");

    let external = js_sys::Reflect::get(&result, &JsValue::from_str("external_descriptor"))
        .expect("missing external_descriptor");
    let internal = js_sys::Reflect::get(&result, &JsValue::from_str("internal_descriptor"))
        .expect("missing internal_descriptor");
    let first_address = js_sys::Reflect::get(&result, &JsValue::from_str("first_address"))
        .expect("missing first_address");
    let changeset = js_sys::Reflect::get(&result, &JsValue::from_str("changeset_json"))
        .expect("missing changeset_json");

    assert!(external.is_string(), "external_descriptor should be string");
    assert!(internal.is_string(), "internal_descriptor should be string");
    assert!(first_address.is_string(), "first_address should be string");
    assert!(changeset.is_string(), "changeset_json should be string");

    let addr = first_address.as_string().unwrap();
    assert!(
        addr.starts_with("tb1"),
        "testnet address should start with tb1, got: {addr}"
    );
}

#[wasm_bindgen_test]
fn wallet_session_loads_created_wallet_changeset() {
    let mnemonic = generate_mnemonic(12).expect("generate_mnemonic failed");
    let created_wallet = create_wallet_without_activating(&mnemonic, TESTNET, TAPROOT, 0)
        .expect("create_wallet_without_activating failed");
    let (external, internal) = descriptor_strings(&created_wallet);
    let created_changeset = js_string_field(&created_wallet, "changeset_json");

    let wallet_session =
        WalletSession::new(&external, &internal, TESTNET, &created_changeset, false)
            .expect("load wallet session");

    assert_eq!(
        wallet_session
            .get_current_address()
            .expect("session current address"),
        js_string_field(&created_wallet, "first_address")
    );
    assert_eq!(session_changeset(&wallet_session), created_changeset);
}

#[wasm_bindgen_test]
fn wallet_session_create_from_mnemonic_reveals_addresses() {
    let wallet_session = create_testnet_session(TAPROOT);

    assert_eq!(session_total_sats(&wallet_session), 0.0);
    let first_address = wallet_session
        .get_current_address()
        .expect("session current address");
    assert!(first_address.starts_with("tb1"));
    let next_address = wallet_session
        .get_new_address()
        .expect("session next address");
    assert!(!next_address.is_empty(), "address should not be empty");
    assert!(
        next_address.starts_with("tb1"),
        "testnet address should start with tb1, got: {next_address}"
    );
    assert_ne!(next_address, first_address);
}

#[wasm_bindgen_test]
fn wallet_session_get_balance_returns_jsvalue() {
    let wallet_session = create_testnet_session(TAPROOT);
    let balance = wallet_session.get_balance().expect("get_balance failed");

    let confirmed = js_sys::Reflect::get(&balance, &JsValue::from_str("confirmed_sats"))
        .expect("missing confirmed_sats");
    let total = js_sys::Reflect::get(&balance, &JsValue::from_str("total_sats"))
        .expect("missing total_sats");

    assert!(
        confirmed.as_f64().is_some(),
        "confirmed_sats should be a number"
    );
    assert!(total.as_f64().is_some(), "total_sats should be a number");
    assert_eq!(confirmed.as_f64().unwrap(), 0.0);
    assert_eq!(total.as_f64().unwrap(), 0.0);
}

#[wasm_bindgen_test]
fn wallet_session_export_changeset_returns_json_string() {
    let wallet_session = create_testnet_session(TAPROOT);
    let changeset = session_changeset(&wallet_session);
    assert!(!changeset.is_empty(), "changeset should not be empty");

    let parsed: Result<serde_json::Value, _> = serde_json::from_str(&changeset);
    assert!(parsed.is_ok(), "changeset should be valid JSON");
}

#[wasm_bindgen_test]
fn wallet_session_build_transaction_fails_without_funds() {
    let wallet_session = create_testnet_session(TAPROOT);
    let result =
        wallet_session.build_transaction("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", 10_000, 1.0);
    assert!(
        result.is_err(),
        "build_transaction should fail without funds"
    );
    let error = result.unwrap_err();
    assert_eq!(wasm_error_code(&error), "transaction");
    assert!(
        wasm_error_message(&error).contains("Transaction"),
        "message should mention Transaction, got: {}",
        wasm_error_message(&error)
    );
}

#[wasm_bindgen_test]
fn live_wallet_sessions_keep_independent_balances_and_changesets() {
    let first_session = open_funded_session(TAPROOT, FUNDED_SESSION_SATS);
    let first_changeset = session_changeset(&first_session);
    let first_address = first_session
        .get_current_address()
        .expect("first session current address");

    let second_session = open_funded_session(SEGWIT, OTHER_FUNDED_SESSION_SATS);
    let second_changeset_before = session_changeset(&second_session);
    assert_ne!(second_changeset_before, first_changeset);

    second_session
        .get_new_address()
        .expect("second session next address");
    let second_changeset_after = session_changeset(&second_session);
    assert_ne!(second_changeset_after, second_changeset_before);

    let created_session = create_testnet_session(SEGWIT);
    assert_eq!(session_total_sats(&created_session), 0.0);

    assert_eq!(session_changeset(&first_session), first_changeset);
    assert_eq!(
        first_session
            .get_current_address()
            .expect("first session address after other sessions"),
        first_address
    );
    assert_eq!(
        session_total_sats(&first_session),
        FUNDED_SESSION_SATS as f64
    );

    assert_eq!(session_changeset(&second_session), second_changeset_after);
    assert_eq!(
        session_total_sats(&second_session),
        OTHER_FUNDED_SESSION_SATS as f64
    );
}
