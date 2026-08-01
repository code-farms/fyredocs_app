/**
 * Saved-signatures store (Phase 7). PNG bytes live under library/signatures/
 * (outside the orphan sweep — see files.ts); the small index rides
 * AsyncStorage under one key (ActiveOrgContext pattern). Not SecureStore: a
 * signature image is content, not a credential.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  deleteLibraryFile,
  readBase64File,
  signatureRelPath,
  writeBase64File,
} from '@/lib/library/files';

const STORAGE_KEY = 'fyredocs.signatures.v1';

export interface SavedSignature {
  id: string;
  relPath: string;
  /** PNG height/width — placement math needs the aspect without decoding. */
  aspect: number;
  createdAt: number;
}

const readIndex = async (): Promise<SavedSignature[]> => {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedSignature[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeIndex = (list: SavedSignature[]): Promise<void> =>
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list)).catch(() => {});

export const listSignatures = (): Promise<SavedSignature[]> => readIndex();

/** Persists a drawn signature (transparent PNG, base64) and returns it. */
export const saveSignature = async (
  pngBase64: string,
  width: number,
  height: number
): Promise<SavedSignature> => {
  const id = `sig-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  const relPath = signatureRelPath(id);
  await writeBase64File(relPath, pngBase64);
  const sig: SavedSignature = {
    id,
    relPath,
    aspect: width > 0 ? height / width : 0.33,
    createdAt: Date.now(),
  };
  const list = await readIndex();
  await writeIndex([sig, ...list]);
  return sig;
};

/** PNG data URL for a saved signature — the sign-pdf options payload shape. */
export const signatureDataUrl = async (sig: SavedSignature): Promise<string> =>
  `data:image/png;base64,${await readBase64File(sig.relPath)}`;

export const deleteSignature = async (id: string): Promise<void> => {
  const list = await readIndex();
  const target = list.find((s) => s.id === id);
  await writeIndex(list.filter((s) => s.id !== id));
  if (target) deleteLibraryFile(target.relPath);
};
