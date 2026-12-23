import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function getFriendlyFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): string {
  const raw = error instanceof Error ? error.message : String(error);
  console.error('Firestore Error:', { operationType, path, error: raw });

  const lower = raw.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'ບໍ່ມີສິດດຳເນີນການ (ກະລຸນາກວດອີເມວທີ່ຢືນຢັນແລ້ວ ແລະ ລອງເຂົ້າສູ່ລະບົບໃໝ່)';
  }
  if (lower.includes('already-exists')) {
    return 'ຂໍ້ມູນນີ້ມີຢູ່ໃນລະບົບແລ້ວ (ເລກ IMEI ຫຼື ລະຫັດຊ້ຳ)';
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return 'ບໍ່ສາມາດເຊື່ອມຕໍ່ເຊີບເວີໄດ້ ກະລຸນາກວດສອບອິນເຕີເນັດແລ້ວລອງໃໝ່';
  }
  if (lower.includes('failed-precondition') || lower.includes('index')) {
    return 'ຖານຂໍ້ມູນຍັງບໍ່ພ້ອມສຳລັບຄຳສັ່ງນີ້ ກະລຸນາລອງໃໝ່ອີກຄັ້ງ';
  }
  return `ເກີດຂໍ້ຜິດພາດໃນການບັນທຶກຂໍ້ມູນ: ${raw}`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function makeSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  const timePart = Date.now().toString(36);
  return `${prefix}_${timePart}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Generates a deterministic document ID per owner + IMEI so Firestore itself
 * atomically prevents duplicate IMEI creation.
 */
export function makeDeterministicImeiId(uid: string, imei: string): string {
  const ownerPart = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
  const imeiPart = imei.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return `imei_${ownerPart}_${imeiPart}`.slice(0, 128);
}
