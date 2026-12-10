import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { DocumentMessage, DocumentRecord, ThemePreference } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
] as const;

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  provider.addScope(scope);
}

// Strict in-memory token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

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
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuth(
  onUserChange: (user: User | null, accessToken: string | null) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedAccessToken = null;
      onUserChange(null, null);
      return;
    }
    if (!isSigningIn) {
      onUserChange(user, cachedAccessToken);
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken ?? null;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getCachedDriveToken(): string | null {
  return cachedAccessToken;
}

export async function signOutUser(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

function toSafeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

export async function upsertUserProfile(
  user: User,
  themePreference: ThemePreference
): Promise<ThemePreference> {
  const uid = toSafeId(user.uid);
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: (user.displayName || user.email || 'Pengguna').slice(0, 120),
        email: (user.email || 'user@example.com').slice(0, 200),
        photoUrl: (user.photoURL || '').slice(0, 500),
        themePreference,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return themePreference;
    }
    const existingData = snap.data();
    const savedTheme = existingData?.themePreference as ThemePreference | undefined;
    return savedTheme && ['auto', 'light', 'dark'].includes(savedTheme)
      ? savedTheme
      : themePreference;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function saveUserThemePreference(
  uidRaw: string,
  themePreference: ThemePreference
): Promise<void> {
  const uid = toSafeId(uidRaw);
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      themePreference,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

function tsToMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  return Date.now();
}

export async function fetchUserDocuments(uidRaw: string): Promise<DocumentRecord[]> {
  const uid = toSafeId(uidRaw);
  const docsPath = `users/${uid}/documents`;
  try {
    const q = query(
      collection(db, docsPath),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => {
      const data = d.data();
      return {
        docId: String(data.docId || d.id),
        ownerId: String(data.ownerId || uid),
        title: String(data.title || 'Dokumen'),
        fileName: String(data.fileName || 'dokumen'),
        fileType: data.fileType || 'pdf',
        mimeType: String(data.mimeType || 'application/pdf'),
        fileSize: Number(data.fileSize || 0),
        source: data.source || 'upload',
        driveFileId: String(data.driveFileId || ''),
        executiveSummary: String(data.executiveSummary || ''),
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
        topics: Array.isArray(data.topics) ? data.topics : [],
        metrics: Array.isArray(data.metrics) ? data.metrics : [],
        tables: Array.isArray(data.tables) ? data.tables : [],
        sections: Array.isArray(data.sections) ? data.sections : [],
        starred: Boolean(data.starred),
        createdAtMs: tsToMs(data.createdAt),
        updatedAtMs: tsToMs(data.updatedAt),
      } as DocumentRecord;
    });
    docs.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return docs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, docsPath);
  }
}

export async function saveDocumentAnalysis(
  uidRaw: string,
  record: Omit<DocumentRecord, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>
): Promise<DocumentRecord> {
  const uid = toSafeId(uidRaw);
  const docId = toSafeId(record.docId);
  const docPath = `users/${uid}/documents/${docId}`;

  const payload = {
    docId,
    ownerId: uid,
    title: record.title.slice(0, 240) || 'Dokumen Tanpa Judul',
    fileName: record.fileName.slice(0, 255) || 'dokumen',
    fileType: record.fileType,
    mimeType: record.mimeType.slice(0, 150) || 'application/pdf',
    fileSize: Math.max(0, Math.min(104857600, Math.floor(record.fileSize || 0))),
    source: record.source,
    driveFileId: (record.driveFileId || '').slice(0, 160),
    executiveSummary: record.executiveSummary.slice(0, 12000) || 'Ringkasan tersedia.',
    keyPoints: (record.keyPoints || []).slice(0, 25).map((k) => String(k).slice(0, 900)),
    topics: (record.topics || []).slice(0, 15).map((t) => String(t).slice(0, 80)),
    metrics: (record.metrics || []).slice(0, 20),
    tables: (record.tables || []).slice(0, 10),
    sections: (record.sections || []).slice(0, 35),
    starred: Boolean(record.starred),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'documents', docId), payload);
    const now = Date.now();
    return {
      ...record,
      docId,
      ownerId: uid,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function updateDocumentMeta(
  uidRaw: string,
  docIdRaw: string,
  updates: { title?: string; starred?: boolean }
): Promise<void> {
  const uid = toSafeId(uidRaw);
  const docId = toSafeId(docIdRaw);
  const docPath = `users/${uid}/documents/${docId}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.title === 'string' && updates.title.trim().length > 0) {
    patch.title = updates.title.trim().slice(0, 240);
  }
  if (typeof updates.starred === 'boolean') {
    patch.starred = updates.starred;
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'documents', docId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteDocumentAnalysis(
  uidRaw: string,
  docIdRaw: string
): Promise<void> {
  const uid = toSafeId(uidRaw);
  const docId = toSafeId(docIdRaw);
  const docPath = `users/${uid}/documents/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'documents', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function fetchDocumentMessages(
  uidRaw: string,
  docIdRaw: string
): Promise<DocumentMessage[]> {
  const uid = toSafeId(uidRaw);
  const docId = toSafeId(docIdRaw);
  const msgPath = `users/${uid}/documents/${docId}/messages`;
  try {
    const q = query(
      collection(db, msgPath),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const msgs: DocumentMessage[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        messageId: String(data.messageId || d.id),
        ownerId: String(data.ownerId || uid),
        docId: String(data.docId || docId),
        role: data.role === 'user' ? 'user' : 'assistant',
        content: String(data.content || ''),
        citations: Array.isArray(data.citations) ? data.citations : [],
        createdAtMs: tsToMs(data.createdAt),
      };
    });
    msgs.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return msgs;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, msgPath);
  }
}

export async function saveDocumentMessage(
  uidRaw: string,
  docIdRaw: string,
  msg: Omit<DocumentMessage, 'ownerId' | 'docId' | 'createdAtMs'>
): Promise<DocumentMessage> {
  const uid = toSafeId(uidRaw);
  const docId = toSafeId(docIdRaw);
  const messageId = toSafeId(msg.messageId);
  const msgPath = `users/${uid}/documents/${docId}/messages/${messageId}`;

  const payload = {
    messageId,
    ownerId: uid,
    docId,
    role: msg.role,
    content: msg.content.slice(0, 15000) || '-',
    citations: (msg.citations || []).slice(0, 12).map((c) => String(c).slice(0, 120)),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'documents', docId, 'messages', messageId), payload);
    return {
      ...msg,
      messageId,
      ownerId: uid,
      docId,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}
