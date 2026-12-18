import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

function isPickerCancel(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'ERR_PICKER_CANCELLED';
}

/**
 * Lets the user choose where to keep a text file: a folder on Android, the
 * share sheet (which has "Save to Files") on iOS. Returns true only when the
 * file is known to be saved; the share sheet doesn't report what was done.
 */
export async function saveTextFile(
  name: string,
  contents: string
): Promise<boolean> {
  if (Platform.OS === 'android') {
    let folder: Directory;
    try {
      folder = await Directory.pickDirectoryAsync();
    } catch (error) {
      if (isPickerCancel(error)) return false;
      throw error;
    }
    await folder.createFile(name, 'application/json').write(contents);
    return true;
  }

  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  try {
    await file.write(contents);
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
    });
  } finally {
    file.delete();
  }
  return false;
}

/** Returns the contents of a file the user picks, or null if they cancel. */
export async function pickTextFile(): Promise<string | null> {
  // No MIME filter: some Android file providers don't label .json files.
  const picked = await File.pickFileAsync();
  return picked.canceled ? null : picked.result.text();
}
