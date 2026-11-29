/**
 * A deployment configured with DRAFT_EXPIRY_DAYS=12, for the spec that proves the setting is
 * honoured (INT-003). Imported before the harness, so the app module reads it when it loads;
 * the spec removes it again after its run, so later files see the default.
 */
process.env.DRAFT_EXPIRY_DAYS = "12";
