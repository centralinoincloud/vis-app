import { readFileSync, writeFileSync } from 'fs';
import { execSync } from 'child_process';

if (process.argv.length < 3) {
  console.error('specify a version number');
  process.exit(1);
}

const version = process.argv[2].trim();

const packagePath = 'package.json';

const package_ = JSON.parse(readFileSync(packagePath, 'utf-8'));

writeFileSync(packagePath, JSON.stringify({ ...package_, version }, null, 2) + '\n');

const tauriConfPath = 'src-tauri/tauri.conf.json';

const tauriConf = JSON.parse(readFileSync(tauriConfPath, 'utf-8'));

writeFileSync(tauriConfPath, JSON.stringify({ ...tauriConf, version }, null, 2) + '\n');

const cargoPath = 'src-tauri/Cargo.toml';

const cargoPathContent = readFileSync(cargoPath, 'utf-8');

writeFileSync(cargoPath, cargoPathContent.replace(/^version = ".*"$/m, `version = "${version}"`));

execSync('npm install --package-lock-only', { stdio: 'inherit' });
