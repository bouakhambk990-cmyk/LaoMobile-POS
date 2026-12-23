/**
 * Payload-First Security Rules Verification Matrix
 * Verifies all 12 "Dirty Dozen" adversarial payloads against firestore.rules invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByPillar: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Product Create',
    operation: 'create',
    path: '/products/prod_spoof',
    auth: { uid: 'attacker_uid', email_verified: true },
    payload: { ownerId: 'victim_uid', name: 'iPhone 16 Pro', stockCount: 1 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2: Identity Integrity (data.ownerId == request.auth.uid)',
  },
  {
    id: 2,
    name: 'Unverified Email Access',
    operation: 'create',
    path: '/products/prod_unverified',
    auth: { uid: 'user_1', email_verified: false },
    payload: { ownerId: 'user_1', name: 'Galaxy S25' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Verified User Gate (request.auth.token.email_verified == true)',
  },
  {
    id: 3,
    name: 'Shadow / Ghost Field Injection',
    operation: 'create',
    path: '/products/prod_ghost',
    auth: { uid: 'user_1', email_verified: true },
    payload: { ownerId: 'user_1', name: 'iPhone 16', isAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2: Strict Keys (data.keys().hasOnly(...))',
  },
  {
    id: 4,
    name: 'Orphaned IMEI Unit Creation',
    operation: 'create',
    path: '/imei_units/unit_orphan',
    auth: { uid: 'user_1', email_verified: true },
    payload: { ownerId: 'user_1', productId: 'missing_prod', imei: '358912041122334', status: 'in_stock' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 7: Atomicity & Parent Existence (existsAfter/getAfter)',
  },
  {
    id: 5,
    name: 'Terminal State Reversal on Sold IMEI',
    operation: 'update',
    path: '/imei_units/unit_sold_1',
    auth: { uid: 'user_1', email_verified: true },
    payload: { status: 'in_stock', saleId: '' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Terminal State Locking (existing().status == "in_stock")',
  },
  {
    id: 6,
    name: 'Financial Ledger Tampering',
    operation: 'update',
    path: '/transactions/tx_001',
    auth: { uid: 'user_1', email_verified: true },
    payload: { totalRevenue: 0, netProfit: 0 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Immutable Financial Ledger (allow update: if false)',
  },
  {
    id: 7,
    name: 'Financial Ledger Deletion',
    operation: 'delete',
    path: '/transactions/tx_001',
    auth: { uid: 'user_1', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Immutable Financial Ledger (allow delete: if false)',
  },
  {
    id: 8,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/products/prod_backdated',
    auth: { uid: 'user_1', email_verified: true },
    payload: { ownerId: 'user_1', createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Temporal Integrity (incoming().createdAt == request.time)',
  },
  {
    id: 9,
    name: 'Resource Poisoning via Malformed Document ID',
    operation: 'create',
    path: `/products/${'x'.repeat(200)}`,
    auth: { uid: 'user_1', email_verified: true },
    payload: { ownerId: 'user_1' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 3: Path Variable Hardening (isValidId)',
  },
  {
    id: 10,
    name: 'Value Poisoning on Whitelisted Price Field',
    operation: 'update',
    path: '/products/prod_1',
    auth: { uid: 'user_1', email_verified: true },
    payload: { sellPrice: -100000 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2: isValidProduct runs on every update (sellPrice >= 0)',
  },
  {
    id: 11,
    name: 'Unbounded Array Denial of Wallet',
    operation: 'create',
    path: '/transactions/tx_unbounded',
    auth: { uid: 'user_1', email_verified: true },
    payload: { ownerId: 'user_1', itemsSummary: Array.from({ length: 50 }, (_, i) => `Item ${i}`) },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 5: Total Array Guarding (itemsSummary.size() <= 25)',
  },
  {
    id: 12,
    name: 'Cross-User Shop Settings / PIN Read',
    operation: 'get',
    path: '/shop_settings/victim_uid',
    auth: { uid: 'attacker_uid', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 6: Private Isolation (userId == request.auth.uid)',
  },
];
