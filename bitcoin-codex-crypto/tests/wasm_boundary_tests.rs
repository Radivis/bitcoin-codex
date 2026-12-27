use wasm_bindgen::JsValue;
use wasm_bindgen_test::*;

wasm_bindgen_test_configure!(run_in_browser);

use bitcoin_codex_crypto::{
    WalletSession, create_wallet, derive_descriptors, export_changeset, generate_mnemonic,
    get_balance, get_new_address, load_wallet, validate_mnemonic,
};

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

fn create_test_wallet() -> JsValue {
    let mnemonic = generate_mnemonic(12).expect("generate_mnemonic failed");
    create_wallet(&mnemonic, "testnet", "taproot", 0).expect("create_wallet failed")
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

fn assert_global_slot_unchanged_after_session_work(
    global_balance_before: Result<JsValue, JsValue>,
    global_export_before: Result<String, JsValue>,
) {
    match (global_balance_before, get_balance()) {
        (Err(before_error), Err(after_error)) => {
            assert_eq!(wasm_error_code(&before_error), "no_active_wallet");
            assert_eq!(wasm_error_code(&after_error), "no_active_wallet");
        }
        (Ok(before_balance), Ok(after_balance)) => {
            assert_eq!(
                balance_total_sats(&after_balance),
                balance_total_sats(&before_balance)
            );
            assert_eq!(
                export_changeset().expect("committed export after session"),
                global_export_before.expect("committed export before session")
            );
        }
        (before, after) => panic!(
            "session work changed whether a committed wallet is loaded: before_ok={} after_ok={}",
            before.is_ok(),
            after.is_ok()
        ),
    }
}

#[wasm_bindgen_test]
fn get_balance_without_wallet_returns_structured_error() {
    let result = get_balance();
    if result.is_ok() {
        // wasm-bindgen tests share one module instance, so a previous test may have loaded a wallet.
        return;
    }
    let error = result.unwrap_err();
    assert_eq!(wasm_error_code(&error), "no_active_wallet");
    assert!(
        wasm_error_message(&error).contains("No active wallet"),
        "message should mention no active wallet, got: {}",
        wasm_error_message(&error)
    );
}

#[wasm_bindgen_test]
fn wallet_session_get_balance_without_active_wallet() {
    let mnemonic = generate_mnemonic(12).expect("generate failed");
    let descriptors =
        derive_descriptors(&mnemonic, "testnet", "taproot", 0).expect("derive failed");
    let external = js_sys::Reflect::get(&descriptors, &JsValue::from_str("external_descriptor"))
        .expect("external_descriptor")
        .as_string()
        .expect("external_descriptor string");
    let internal = js_sys::Reflect::get(&descriptors, &JsValue::from_str("internal_descriptor"))
        .expect("internal_descriptor")
        .as_string()
        .expect("internal_descriptor string");

    let global_balance_before = get_balance();
    let global_export_before = export_changeset();

    let session = WalletSession::new(&external, &internal, "testnet", "{}", true)
        .expect("open wallet session");
    let balance = session.get_balance().expect("session get_balance");
    let confirmed = js_sys::Reflect::get(&balance, &JsValue::from_str("confirmed_sats"))
        .expect("missing confirmed_sats");
    assert_eq!(confirmed.as_f64().unwrap(), 0.0);

    drop(session);
    assert_global_slot_unchanged_after_session_work(global_balance_before, global_export_before);
}

fn descriptor_strings(descriptors: &JsValue) -> (String, String) {
    let external = js_sys::Reflect::get(descriptors, &JsValue::from_str("external_descriptor"))
        .expect("external_descriptor")
        .as_string()
        .expect("external_descriptor string");
    let internal = js_sys::Reflect::get(descriptors, &JsValue::from_str("internal_descriptor"))
        .expect("internal_descriptor")
        .as_string()
        .expect("internal_descriptor string");
    (external, internal)
}

fn balance_total_sats(balance: &JsValue) -> f64 {
    js_sys::Reflect::get(balance, &JsValue::from_str("total_sats"))
        .expect("missing total_sats")
        .as_f64()
        .expect("total_sats number")
}

#[wasm_bindgen_test]
async fn wallet_session_sync_without_active_wallet_is_callable() {
    let mnemonic = generate_mnemonic(12).expect("generate failed");
    let descriptors =
        derive_descriptors(&mnemonic, "testnet", "taproot", 0).expect("derive failed");
    let (external, internal) = descriptor_strings(&descriptors);

    let global_balance_before = get_balance();
    let global_export_before = export_changeset();

    let session = WalletSession::new(&external, &internal, "testnet", "{}", true)
        .expect("open wallet session");
    let result = session.sync_wallet("http://localhost:99999").await;
    assert!(
        result.is_err(),
        "session sync_wallet with bad URL should return an error, not panic"
    );

    drop(session);
    assert_global_slot_unchanged_after_session_work(global_balance_before, global_export_before);
}

#[wasm_bindgen_test]
async fn wallet_session_sync_and_export_leave_committed_wallet_unchanged() {
    create_test_wallet();
    let committed_export_before = export_changeset().expect("committed export");
    let committed_balance_before = get_balance().expect("committed balance");
    let committed_total_before = balance_total_sats(&committed_balance_before);

    let sidecar_mnemonic = generate_mnemonic(12).expect("generate sidecar mnemonic");
    let sidecar_descriptors =
        derive_descriptors(&sidecar_mnemonic, "testnet", "segwit", 0).expect("derive sidecar");
    let (external, internal) = descriptor_strings(&sidecar_descriptors);

    let session = WalletSession::new(&external, &internal, "testnet", "{}", true)
        .expect("open sidecar session");
    let session_export = session.export_changeset().expect("session export");
    assert_ne!(
        session_export, committed_export_before,
        "sidecar export should belong to the session, not the committed wallet"
    );

    let sync_result = session.sync_wallet("http://localhost:99999").await;
    assert!(
        sync_result.is_err(),
        "sidecar sync with bad URL should fail without touching the committed wallet"
    );
    drop(session);

    let committed_export_after = export_changeset().expect("committed export after session");
    assert_eq!(committed_export_after, committed_export_before);
    let committed_balance_after = get_balance().expect("committed balance after session");
    assert_eq!(
        balance_total_sats(&committed_balance_after),
        committed_total_before
    );
}

#[wasm_bindgen_test]
async fn wallet_session_full_scan_without_active_wallet_is_callable() {
    let mnemonic = generate_mnemonic(12).expect("generate failed");
    let descriptors =
        derive_descriptors(&mnemonic, "testnet", "taproot", 0).expect("derive failed");
    let (external, internal) = descriptor_strings(&descriptors);

    let global_balance_before = get_balance();
    let global_export_before = export_changeset();

    let session = WalletSession::new(&external, &internal, "testnet", "{}", true)
        .expect("open wallet session");
    let result = session.full_scan_wallet("http://localhost:99999", 20).await;
    assert!(
        result.is_err(),
        "session full_scan_wallet with bad URL should return an error, not panic"
    );

    drop(session);
    assert_global_slot_unchanged_after_session_work(global_balance_before, global_export_before);
}

#[wasm_bindgen_test]
async fn wallet_session_full_scan_and_export_leave_committed_wallet_unchanged() {
    create_test_wallet();
    let committed_export_before = export_changeset().expect("committed export");
    let committed_balance_before = get_balance().expect("committed balance");
    let committed_total_before = balance_total_sats(&committed_balance_before);

    let sidecar_mnemonic = generate_mnemonic(12).expect("generate sidecar mnemonic");
    let sidecar_descriptors =
        derive_descriptors(&sidecar_mnemonic, "testnet", "segwit", 0).expect("derive sidecar");
    let (external, internal) = descriptor_strings(&sidecar_descriptors);

    let session = WalletSession::new(&external, &internal, "testnet", "{}", true)
        .expect("open sidecar session");
    let full_scan_result = session.full_scan_wallet("http://localhost:99999", 20).await;
    assert!(
        full_scan_result.is_err(),
        "sidecar full scan with bad URL should fail without touching the committed wallet"
    );
    drop(session);

    let committed_export_after = export_changeset().expect("committed export after session");
    assert_eq!(committed_export_after, committed_export_before);
    let committed_balance_after = get_balance().expect("committed balance after session");
    assert_eq!(
        balance_total_sats(&committed_balance_after),
        committed_total_before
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
fn create_wallet_returns_serialized_result() {
    let result = create_test_wallet();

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
fn get_new_address_returns_string_after_wallet_creation() {
    create_test_wallet();
    let address = get_new_address().expect("get_new_address failed");
    assert!(!address.is_empty(), "address should not be empty");
    assert!(
        address.starts_with("tb1"),
        "testnet address should start with tb1, got: {address}"
    );
}

#[wasm_bindgen_test]
fn get_balance_returns_jsvalue_after_wallet_creation() {
    create_test_wallet();
    let balance = get_balance().expect("get_balance failed");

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
fn export_changeset_returns_json_string() {
    create_test_wallet();
    let changeset = export_changeset().expect("export_changeset failed");
    assert!(!changeset.is_empty(), "changeset should not be empty");

    let parsed: Result<serde_json::Value, _> = serde_json::from_str(&changeset);
    assert!(parsed.is_ok(), "changeset should be valid JSON");
}

#[wasm_bindgen_test]
fn build_transaction_fails_without_funds() {
    create_test_wallet();
    let result = bitcoin_codex_crypto::build_transaction(
        "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
        10_000,
        1.0,
        "testnet",
    );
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
async fn sync_wallet_async_export_is_callable() {
    create_test_wallet();
    let result = bitcoin_codex_crypto::sync_wallet("http://localhost:99999").await;
    assert!(
        result.is_err(),
        "sync_wallet with bad URL should return an error, not panic"
    );
}

fn session_from_mnemonic(mnemonic: &str, address_type: &str) -> WalletSession {
    WalletSession::create_from_mnemonic(mnemonic, "testnet", address_type, 0)
        .expect("create session from mnemonic")
}

#[wasm_bindgen_test]
fn wallet_session_create_from_mnemonic_leaves_active_slot_empty() {
    let global_balance_before = get_balance();
    let global_export_before = export_changeset();

    let mnemonic = generate_mnemonic(12).expect("generate failed");
    let session = session_from_mnemonic(&mnemonic, "taproot");

    let session_balance = session.get_balance().expect("session balance");
    assert_eq!(balance_total_sats(&session_balance), 0.0);
    let first_address = session
        .get_current_address()
        .expect("session current address");
    assert!(first_address.starts_with("tb1"));
    let next_address = session.get_new_address().expect("session next address");
    assert_ne!(next_address, first_address);

    assert_global_slot_unchanged_after_session_work(global_balance_before, global_export_before);
}

#[wasm_bindgen_test]
fn held_session_survives_global_load_wallet_overwrite() {
    let mnemonic_a = generate_mnemonic(12).expect("generate a");
    let session_a = session_from_mnemonic(&mnemonic_a, "taproot");
    let export_a = session_a.export_changeset().expect("export session a");
    let address_a = session_a
        .get_current_address()
        .expect("session a current address");

    let mnemonic_b = generate_mnemonic(12).expect("generate b");
    let descriptors_b = derive_descriptors(&mnemonic_b, "testnet", "segwit", 0).expect("derive b");
    let (external_b, internal_b) = descriptor_strings(&descriptors_b);
    load_wallet(&external_b, &internal_b, "testnet", "{}", true).expect("load wallet b into slot");

    assert_eq!(
        session_a
            .export_changeset()
            .expect("export session a after slot load"),
        export_a,
        "held session must keep its changeset after global load_wallet"
    );
    assert_eq!(
        session_a
            .get_current_address()
            .expect("session a address after slot load"),
        address_a
    );
    assert_eq!(
        balance_total_sats(&session_a.get_balance().expect("session a balance")),
        0.0
    );
}

#[wasm_bindgen_test]
fn held_session_survives_global_create_wallet_overwrite() {
    let mnemonic_a = generate_mnemonic(12).expect("generate a");
    let session_a = session_from_mnemonic(&mnemonic_a, "taproot");
    let export_a = session_a.export_changeset().expect("export session a");

    let mnemonic_b = generate_mnemonic(12).expect("generate b");
    create_wallet(&mnemonic_b, "testnet", "segwit", 0).expect("create wallet b into slot");

    assert_eq!(
        session_a
            .export_changeset()
            .expect("export session a after slot create"),
        export_a,
        "held session must keep its changeset after global create_wallet"
    );
    get_balance().expect("slot wallet b is loaded");
}
