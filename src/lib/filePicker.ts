import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

import { PickedFile, ToolDefinition } from '@/types';

const guessMime = (name: string): string => {
  const ext = name.split('.').pop()?.toLowerCase();
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    html: 'text/html',
  };
  return (ext && map[ext]) || 'application/octet-stream';
};

/** Whether the tool consumes images (uses the photo library / camera). */
export const isImageTool = (tool: ToolDefinition): boolean =>
  tool.acceptedFileTypes.some((t) => t.startsWith('image/'));

const acceptedMimeTypes = (tool: ToolDefinition): string[] => {
  const mimes = tool.acceptedFileTypes.filter((t) => t.includes('/'));
  return mimes.length > 0 ? mimes : ['*/*'];
};

/** Pick documents matching the tool's accepted types. */
export const pickDocuments = async (tool: ToolDefinition): Promise<PickedFile[]> => {
  const result = await DocumentPicker.getDocumentAsync({
    type: acceptedMimeTypes(tool),
    multiple: tool.maxFiles > 1,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return [];
  return result.assets.slice(0, tool.maxFiles).map((a) => ({
    uri: a.uri,
    name: a.name ?? 'file',
    size: a.size ?? 0,
    mimeType: a.mimeType ?? guessMime(a.name ?? ''),
  }));
};

/** Pick images from the photo library. */
export const pickImages = async (tool: ToolDefinition): Promise<PickedFile[]> => {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return [];
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: tool.maxFiles > 1,
    selectionLimit: tool.maxFiles,
    quality: 1,
  });
  if (result.canceled) return [];
  return result.assets.map((a, i) => ({
    uri: a.uri,
    name: a.fileName ?? `image_${i + 1}.jpg`,
    size: a.fileSize ?? 0,
    mimeType: a.mimeType ?? guessMime(a.fileName ?? 'x.jpg'),
  }));
};

/** Capture a photo with the camera (for scan-to-pdf). */
export const captureImage = async (): Promise<PickedFile[]> => {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return [];
  const result = await ImagePicker.launchCameraAsync({ quality: 1 });
  if (result.canceled) return [];
  return result.assets.map((a, i) => ({
    uri: a.uri,
    name: a.fileName ?? `scan_${Date.now()}_${i}.jpg`,
    size: a.fileSize ?? 0,
    mimeType: a.mimeType ?? 'image/jpeg',
  }));
};
