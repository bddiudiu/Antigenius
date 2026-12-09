import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { home, root, join, write, read, noLinks } from './io.mjs';

const label = 'io.gravitykit.desktop';
const program = path.join(root, 'bin/gravitykit.mjs');
const node = process.execPath;
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const unitArg = (value) =>
  '"' +
  value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%').replaceAll('$', '$$') +
  '"';

export function servicePlan(platform = process.platform) {
  if ([node, program, home].some((s) => /[\r\n]/.test(s))) throw new Error('Invalid executable path');
  if (platform === 'darwin') {
    const file = path.join(home, 'Library/LaunchAgents', label + '.plist');
    const args = [node, program, 'serve'].map((s) => '<string>' + xml(s) + '</string>').join('');
    const body =
      '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>' +
      '<key>Label</key><string>' +
      label +
      '</string><key>ProgramArguments</key><array>' +
      args +
      '</array><key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>' +
      '<key>StandardErrorPath</key><string>' +
      xml(join('service.log')) +
      '</string></dict></plist>\n';
    return { file, body };
  }
  if (platform === 'win32') {
    const file = path.join(
      home,
      'AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup/GravityKit.vbs',
    );
    const command = ('"' + node + '" "' + program + '" serve').replaceAll('"', '""');
    return { file, body: 'CreateObject("WScript.Shell").Run "' + command + '", 0, False\r\n' };
  }
  const file = path.join(home, '.config/systemd/user/gravitykit.service');
  const body =
    '[Unit]\nDescription=GravityKit desktop tools\n[Service]\nExecStart=' +
    [node, program, 'serve'].map(unitArg).join(' ') +
    '\nRestart=on-failure\nRestartSec=8\n[Install]\nWantedBy=default.target\n';
  return { file, body };
}

function call(cmd, ...args) {
  execFileSync(cmd, args, { stdio: 'pipe', timeout: 12000 });
}
export function service(enable, previous) {
  if (process.env.GRAVITYKIT_HOME) throw new Error('System registration is disabled in a sandbox');
  const { file, body } = servicePlan();
  const present = read(noLinks(file), null);
  if (present !== null && present !== body && present !== previous)
    throw new Error('Service file changed independently: ' + file);
  if (enable) write(file, body);
  if (process.platform === 'darwin') {
    const domain = 'gui/' + process.getuid();
    try {
      call('launchctl', 'bootout', domain + '/' + label);
    } catch {
      /* first registration */
    }
    if (enable) call('launchctl', 'bootstrap', domain, file);
  } else if (process.platform === 'win32') {
    if (enable)
      spawn(node, [program, 'serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else {
    call('systemctl', '--user', 'daemon-reload');
    if (enable) {
      call('systemctl', '--user', 'enable', 'gravitykit.service');
      call('systemctl', '--user', 'restart', 'gravitykit.service');
    } else call('systemctl', '--user', 'disable', '--now', 'gravitykit.service');
  }
  if (!enable) fs.rmSync(file, { force: true });
}

export function launch() {
  if (process.env.GRAVITYKIT_HOME) throw new Error('Cannot launch outside the sandbox');
  const args = ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'];
  if (process.platform === 'darwin') call('open', '-a', 'Antigravity', '--args', ...args);
  else {
    const app =
      process.platform === 'win32'
        ? path.join(home, 'AppData/Local/Programs/Antigravity/Antigravity.exe')
        : 'antigravity';
    const child = spawn(app, args, { detached: true, stdio: 'ignore', windowsHide: true });
    return new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve('Launch requested.');
      });
    });
  }
  return 'Launch requested. If an existing instance has no debugging port, quit it normally first.';
}
