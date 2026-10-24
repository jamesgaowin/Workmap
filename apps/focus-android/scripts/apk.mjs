import { spawn } from 'node:child_process';
import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(root, '..');
const repoRoot = path.resolve(appRoot, '../..');
const androidHome = process.env.ANDROID_HOME || path.join(process.env.HOME ?? '', 'Library/Android/sdk');

function run(command, args, cwd, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, ANDROID_HOME: androidHome, ...extraEnv },
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} exited ${code}`));
    });
  });
}

await run('npm', ['run', 'build:android', '-w', '@workmap/focus-desktop'], repoRoot);
await run('npx', ['expo', 'prebuild', '--platform', 'android', '--non-interactive'], appRoot);
await mkdir(path.join(appRoot, 'android/app/src/main/assets/web'), { recursive: true });
await cp(path.join(appRoot, 'web'), path.join(appRoot, 'android/app/src/main/assets/web'), { recursive: true });
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
await run(gradlew, ['assembleRelease'], path.join(appRoot, 'android'));
console.log('APK: android/app/build/outputs/apk/release/app-release.apk');
