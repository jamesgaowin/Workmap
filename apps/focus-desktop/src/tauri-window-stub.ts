export function getCurrentWindow(): never {
  throw new Error('Desktop window controls are not available in the Android build.');
}

export class LogicalSize {
  constructor(
    public width: number,
    public height: number,
  ) {}
}
