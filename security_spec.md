# Security Specification & Payload-First TDD (Phase 0)

## 1. Data Invariants

1. **Strict Ownership Isolation**: Every document in `products`, `imei_units`, `transactions`, and `shop_settings` MUST carry an `ownerId` strictly equal to `request.auth.uid`, and `request.auth.token.email_verified == true`.
2. **Relational Parent Existence**: An `imei_units` document cannot be created unless its referenced `products/{productId}` exists (or is created in the same atomic batch via `existsAfter` / `getAfter`) and belongs to the same `ownerId`.
3. **Terminal State Locking**:
   - Once an `imei_units` document reaches `status == 'sold'`, it is permanently locked against updates or deletion.
   - All `transactions` documents are immutable financial ledger records (`status == 'completed'`) and cannot be updated or deleted after creation.
4. **Temporal & Immutable Field Integrity**: `createdAt` must equal `request.time` on creation and can never change on update. `ownerId`, `productId`, and `imei` cannot be reassigned after creation.
5. **Volumetric & Schema Guarding**: Every string has explicit `.size()` bounds, regex patterns match `firebase-blueprint.json`, `itemsSummary` is capped at 1..25 string elements, and ghost/shadow fields are rejected via `hasOnly()`.
6. **Path Variable Hardening**: Single-document operations validate IDs with `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars). List queries explicitly check `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Context | Expected Result |
|---|---------------|-------------|-----------------------------|-----------------|
| 1 | Identity Spoofing | `/products/prod-1` (create) | `{ "ownerId": "victim_uid", "name": "iPhone 16", ... }` signed in as `attacker_uid` | `PERMISSION_DENIED` |
| 2 | Unverified Email Bypass | `/products/prod-2` (create) | Valid payload with `email_verified: false` | `PERMISSION_DENIED` |
| 3 | Ghost / Shadow Field Injection | `/products/prod-3` (create) | Valid Product + `{ "isVerified": true, "role": "admin" }` | `PERMISSION_DENIED` |
| 4 | Orphaned IMEI Write | `/imei_units/u-1` (create) | `{ "productId": "nonexistent_prod", "imei": "358912041122334", ... }` | `PERMISSION_DENIED` |
| 5 | Terminal State Reversal (IMEI) | `/imei_units/sold-unit` (update) | Change `status` from `"sold"` back to `"in_stock"` | `PERMISSION_DENIED` |
| 6 | Financial Ledger Tampering | `/transactions/tx-1` (update) | Modify `totalRevenue` or `netProfit` on completed transaction | `PERMISSION_DENIED` |
| 7 | Financial Ledger Deletion | `/transactions/tx-1` (delete) | Delete completed sales record | `PERMISSION_DENIED` |
| 8 | Client Timestamp Forgery | `/products/prod-4` (create) | `createdAt: "2020-01-01T00:00:00Z"` instead of serverTimestamp | `PERMISSION_DENIED` |
| 9 | Resource Poisoning (1MB ID) | `/products/<200-char-junk-id>` (create) | Oversized / invalid-char document ID | `PERMISSION_DENIED` |
| 10 | Value Poisoning on Update | `/products/prod-1` (update) | Update whitelisted `sellPrice` to `-50000` or string `"free"` | `PERMISSION_DENIED` |
| 11 | Unbounded Array DoW | `/transactions/tx-2` (create) | `itemsSummary` with 50 items (exceeds 25 cap) | `PERMISSION_DENIED` |
| 12 | Cross-User PIN Snooping | `/shop_settings/victim_uid` (get) | Read another user's `shop_settings` containing `pinCode` | `PERMISSION_DENIED` |
