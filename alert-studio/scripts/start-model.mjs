import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) {
  console.error('This launcher expects Windows and LOCALAPPDATA.');
  process.exit(1);
}
const root = join(process.env.LOCALAPPDATA, 'BobbleBuddy', 'model');
const engineDir = join(root, 'b12835');
const engine = join(engineDir, 'llama-server.exe');
const weights = join(root, 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf');
const accessFile = join(root, 'local-access.key');
if (!existsSync(engine) || !existsSync(weights)) {
  console.error(`Extract the Windows Vulkan llama.cpp b12835 release into "${engineDir}" and put Qwen3-4B-Instruct-2507-Q4_K_M.gguf in "${root}". See README.md for links.`);
  process.exit(1);
}
if (!existsSync(accessFile)) {
  try {
    writeFileSync(accessFile, randomBytes(32).toString('hex') + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

const server = spawn(engine, [
  '-m', weights, '--host', '127.0.0.1', '--port', '4272',
  '--ctx-size', '2048', '--parallel', '1', '--threads', '8', '--gpu-layers', '99', '--no-ui',
  '--api-key-file', accessFile,
], { cwd: engineDir, stdio: 'inherit', windowsHide: true });
server.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
server.on('exit', code => { process.exitCode = code ?? 1; });
