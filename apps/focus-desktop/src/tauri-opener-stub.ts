export async function openUrl(): Promise<never> {
  throw new Error('The desktop opener is not available in the Android build.');
}
