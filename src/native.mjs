import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { localFile, enroll } from './projects.mjs';

const run = promisify(execFile);
const mac = process.platform === 'darwin';
const win = process.platform === 'win32';
async function command(program, args) {
  if (process.env.GRAVITYKIT_HOME) throw new Error('Native actions disabled in isolated profiles');
  const { stdout } = await run(program, args, { timeout: 120000, windowsHide: true });
  return stdout.trim();
}
async function dialog(mode) {
  if (mac) {
    const panel = { project: 'choose folder', file: 'choose file', save: 'choose file name' }[mode];
    return command('/usr/bin/osascript', ['-e', 'POSIX path of (' + panel + ')']);
  }
  if (win) {
    const kind = { project: 'FolderBrowserDialog', file: 'OpenFileDialog', save: 'SaveFileDialog' }[mode];
    const field = mode === 'project' ? 'SelectedPath' : 'FileName';
    const script =
      'Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.' +
      kind +
      '; if ($d.ShowDialog() -eq "OK") { $d.' +
      field +
      ' }';
    return command('powershell.exe', ['-NoProfile', '-STA', '-Command', script]);
  }
  const args = ['--file-selection'];
  if (mode === 'project') args.push('--directory');
  if (mode === 'save') args.push('--save', '--confirm-overwrite');
  return command('zenity', args);
}

export async function pickProject() {
  const folder = await dialog('project');
  return folder ? enroll(folder) : null;
}
export async function pickReference(id) {
  const picked = await dialog('file');
  return picked ? localFile(picked, id) : null;
}

export async function fileAction({ target, id, operation }) {
  const file = localFile(target, id);
  const entry = fs.statSync(file, { throwIfNoEntry: false });
  if (operation === 'stat') return { exists: !!entry, folder: !!entry?.isDirectory(), path: file };
  if (operation === 'read') {
    if (!entry?.isFile() || entry.size > 1024 * 1024) throw new Error('Select a text file under 1 MiB');
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const current = fs.fstatSync(fd);
      if (
        entry.dev !== current.dev ||
        entry.ino !== current.ino ||
        !current.isFile() ||
        current.size > 1024 * 1024 ||
        fs.realpathSync(file) !== file
      )
        throw new Error('File changed during access');
      const text = fs.readFileSync(fd, 'utf8');
      if (text.includes('\0')) throw new Error('Binary file');
      return text;
    } finally {
      fs.closeSync(fd);
    }
  }
  if (operation === 'save') {
    if (!entry?.isFile()) throw new Error('File unavailable');
    const dest = await dialog('save');
    if (!dest) return false;
    localFile(file, id);
    fs.copyFileSync(file, dest, fs.constants.COPYFILE_EXCL);
    return true;
  }
  if (entry?.isDirectory() && /\.(app|bundle)$/i.test(file) && operation !== 'reveal')
    throw new Error('Use Reveal for application bundles');
  if (operation === 'reveal') {
    const parent = entry?.isDirectory() ? file : path.dirname(file);
    localFile(parent, id);
    if (mac && entry) await command('open', ['-R', file]);
    else if (win && entry) await command('explorer.exe', ['/select,', file]);
    else await command(mac ? 'open' : win ? 'explorer.exe' : 'xdg-open', [parent]);
  } else if (operation === 'editor') {
    if (mac) await command('open', ['-a', 'Visual Studio Code', file]);
    else await command(win ? 'Code.exe' : 'code', ['--reuse-window', file]);
  } else if (operation === 'choose') {
    if (mac)
      await command('osascript', [
        '-e',
        'on run argv',
        '-e',
        'set appRef to choose application',
        '-e',
        'tell application "Finder" to open (POSIX file (item 1 of argv)) using appRef',
        '-e',
        'end run',
        file,
      ]);
    else if (win) await command('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', file]);
    else await command('gio', ['open', file]);
  } else if (operation === 'open') {
    if (
      !entry ||
      (!entry.isDirectory() &&
        (/\.(command|exe|bat|ps1|sh|vbs|desktop|msi|lnk|com|cmd|app|scpt|url|jar|hta)$/i.test(file) ||
          (!win && entry.mode & 0o111)))
    )
      throw new Error('Use Reveal for executables');
    await command(mac ? 'open' : win ? 'explorer.exe' : 'xdg-open', [file]);
  } else throw new Error('Unknown file action');
  return true;
}
