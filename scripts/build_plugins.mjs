import { readdir } from 'fs/promises';
import { join } from "path";
import { execSync } from "child_process";

const plugins = (await readdir('plugins', { withFileTypes: true }))
  .filter(dirent => dirent.isDirectory())
  .map(dirent => dirent.name);

for (const plugin of plugins) {

  const pluginDir = join('plugins', plugin);

  execSync(`npm install`, { stdio: 'inherit', cwd: pluginDir });

  execSync(`npm run build`, { stdio: 'inherit', cwd: pluginDir });
}
