export async function invoke(): Promise<never> {
  throw new Error('Tauri is not available in the Android build.');
}
