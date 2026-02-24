import { execSync } from 'child_process';
import { randomBytes } from 'crypto';
import { join } from "path";
import { readFile, copyFile, writeFile, mkdir, readdir, cp } from 'fs/promises';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { useNamespaces } from "xpath";
import '@dotenvx/dotenvx/config';

if (process.argv.length < 3 || !['windows', 'android', 'macos', 'ios'].includes(process.argv[2])) {
  console.error('specify a valid platform (windows, android, macos, ios)');
  process.exit(1);
}

const buildHash = randomBytes(6).toString('hex');

process.env.BUILD_HASH = buildHash;

const uploadSentrySourcemaps = process.env.SENTRY_URL && process.env.SENTRY_ORG
  && process.env.SENTRY_PROJECT && process.env.SENTRY_AUTH_TOKEN;

const { productName, version } = JSON.parse((await readFile(join('src-tauri', 'tauri.conf.json'))).toString('utf8'));

const releaseName = `${productName}@${version}_${buildHash}`;

const outputDir = join('release', releaseName);

const distDir = join(outputDir, 'dist');

const config = {
  build: {
    beforeBuildCommand: null,
    frontendDist: join('..', distDir, 'browser').replace(/\\\\/g, '/')
  }
};

execSync(`npm run build -- --output-path ${distDir}`, { stdio: 'inherit' });

if (uploadSentrySourcemaps)
  execSync(`sentry-cli sourcemaps inject ${distDir}`, { stdio: 'inherit' });

switch (process.argv[2]) {

  case 'windows': {

    const targets = [
      { target: 'x86_64-pc-windows-msvc', arch: 'x64' }
    ];

    const assets = [
      ['icon.png', 'icon.png'],
      ['Square44x44Logo.png', 'Square44x44Logo.png'],
      ['Square44x44Logo.png', 'Square44x44Logo.targetsize-44.png'],
      ['Square44x44Logo.png', 'Square44x44Logo.targetsize-44_altform-unplated.png'],
      ['Square44x44Logo.png', 'Square44x44Logo.targetsize-44_altform-lightunplated.png'],
      ['Square150x150Logo.png', 'Square150x150Logo.png'],
      ['Square150x150Logo.png', 'Square150x150Logo.targetsize-150.png'],
      ['Square150x150Logo.png', 'Square150x150Logo.targetsize-150_altform-unplated.png'],
      ['Square150x150Logo.png', 'Square150x150Logo.targetsize-150_altform-lightunplated.png'],
      ['StoreLogo.png', 'StoreLogo.png']
    ];

    for (const { target, arch } of targets) {

      const targetDir = join(outputDir, target);

      const mappingFilePath = join(targetDir, 'mapping');
      const appmanifestPath = join(targetDir, 'appmanifest.xml');
      const priconfigPath = join(targetDir, 'priconfig.xml');
      const resourcesPath = join(targetDir, 'resources.pri');
      const filesDir = join(targetDir, 'files');
      const assetsDir = join(filesDir, 'assets');

      execSync(
        `npm run tauri build -- --config "${JSON.stringify(config).replace(/"/g, '\\"')}" --target ${target}`,
        { stdio: 'inherit' }
      );

      await mkdir(assetsDir, { recursive: true });

      const targetReleaseDir = join('src-tauri', 'target', target, 'release');

      await copyFile(join(targetReleaseDir, 'vis-app.exe'), join(filesDir, 'vis-app.exe'));

      let mapping = `[ResourceMetadata]
"ResourceDimensions" "language-it-it"
"ResourceDimensions" "language-en-us"
"ResourceId" "Default"

[Files]
"${resourcesPath}" "resources.pri"
"${join(filesDir, 'vis-app.exe')}" "vis-app.exe"`;

      for (const [src, dest] of assets) {

        await copyFile(join('src-tauri', 'icons', src), join(assetsDir, dest));

        mapping += `\n"${join(assetsDir, src)}" "${join('assets', dest)}"`;
      }

      for (const file of await readdir(targetReleaseDir)) {

        if (!file.endsWith('.dll') && !file.endsWith('.pdb') && file !== 'ringtone.wav')
          continue;

        await copyFile(join(targetReleaseDir, file), join(filesDir, file));

        mapping += `\n"${join(filesDir, file)}" "${file}"`;
      }

      const mediaStreamerPluginsDir = join(targetReleaseDir, 'mediastreamer', 'plugins')

      await mkdir(join(filesDir, 'mediastreamer', 'plugins'), { recursive: true });

      for (const file of await readdir(mediaStreamerPluginsDir)) {

        await copyFile(join(mediaStreamerPluginsDir, file), join(filesDir, 'mediastreamer', 'plugins', file));

        mapping += `\n"${join(filesDir, 'mediastreamer', 'plugins', file)}" "${join('mediastreamer', 'plugins', file)}"`;
      }

      const shareBelrGrammarsDir = join(targetReleaseDir, 'share', 'belr', 'grammars')

      await mkdir(join(filesDir, 'share', 'belr', 'grammars'), { recursive: true });

      for (const file of await readdir(shareBelrGrammarsDir)) {

        if (!file.endsWith('.belr'))
          continue;

        await copyFile(
          join(shareBelrGrammarsDir, file),
          join(filesDir, 'share', 'belr', 'grammars', file)
        );

        mapping += `\n"${join(filesDir, 'share', 'belr', 'grammars', file)}" "${join('share', 'belr', 'grammars', file)}"`;
      }

      const srcShareSoundsDir = join(targetReleaseDir, 'share', 'sounds', 'linphone');

      const destShareSoundsDir = join(filesDir, 'share', 'sounds', 'linphone');

      await cp(srcShareSoundsDir, destShareSoundsDir,  { recursive: true });

      for (const file of await readdir(destShareSoundsDir, { recursive: true, withFileTypes: true }))
        if (file.isFile())
          mapping += `\n"${join(file.parentPath, file.name)}" "${join('share', 'sounds', 'linphone', file.parentPath.replace(destShareSoundsDir, ''), file.name)}"`;

      await writeFile(mappingFilePath, mapping);

      const manifestContent = (await readFile('appmanifest.xml')).toString('utf8');

      const manifest = new DOMParser().parseFromString(manifestContent, 'text/xml');

      const select = useNamespaces({ 'default': 'http://schemas.microsoft.com/appx/manifest/foundation/windows10' });

      select('//default:Identity/@Version', manifest)[0].value = `${version}.0`;

      select('//default:Identity/@ProcessorArchitecture', manifest)[0].value = arch;

      await writeFile(appmanifestPath, new XMLSerializer().serializeToString(manifest));

      const windowsSdkPath = process.env.WINDOWS_SDK_PATH;

      execSync(
        `"${join(windowsSdkPath, 'makepri.exe')}" createconfig /cf "${priconfigPath}" /dq it-it_en-en /pv 10.0.0`,
        { stdio: 'inherit' }
      );

      execSync(
        `"${join(windowsSdkPath, 'makepri.exe')}" new /pr "${filesDir}" /cf "${priconfigPath}" /of "${resourcesPath}"`,
        { stdio: 'inherit' }
      );

      execSync(
        `"${join(windowsSdkPath, 'makeappx.exe')}" pack /m "${appmanifestPath}" /f "${mappingFilePath}" /p "${join(targetDir, 'visx.msix')}"`,
        { stdio: 'inherit' }
      );
    }

    break;
  }

  case 'android': {

    const targetDir = join(outputDir, 'aarch64-linux-android');

    execSync(
      `npm run tauri android build -- --config "${JSON.stringify(config).replace(/"/g, '\\"')}" --aab true --target aarch64`,
      { stdio: 'inherit' }
    );

    await mkdir(targetDir);

    await copyFile(
      join('src-tauri', 'gen', 'android', 'app', 'build', 'outputs', 'bundle', 'universalRelease', 'app-universal-release.aab'),
      join(targetDir, 'visx.aab')
    );

    if (process.env.SIGNING_KEY_PATH && process.env.SIGNING_KEY_ALIAS
      && process.env.SIGNING_KEY_STORE_PASS && process.env.SIGNING_KEY_PASS)
      execSync(
        [
          `"${join(process.env.JAVA_HOME, 'bin', 'jarsigner.exe')}"`,
          '-sigalg',
          'SHA256withRSA',
          '-digestalg',
          'SHA-256',
          '-keystore',
          `"${process.env.SIGNING_KEY_PATH}"`,
          '-signedjar',
          `"${join(targetDir, 'visx-signed.aab')}"`,
          '-storepass:env',
          'SIGNING_KEY_STORE_PASS',
          '-keypass:env',
          'SIGNING_KEY_PASS',
          join(targetDir, 'visx.aab'),
          `"${process.env.SIGNING_KEY_ALIAS}"`
        ].join(' '),
        { stdio: 'inherit' }
      );

    break;
  }

  case 'macos': {

    const target = 'aarch64-apple-darwin';

    const targetDir = join(outputDir, target);

    execSync(
      `npm run tauri build -- --config "${JSON.stringify(config).replace(/"/g, '\\"')}" --bundles app --target ${target}`,
      { stdio: 'inherit' }
    );

    await mkdir(targetDir);

    await copyFile(
      join('src-tauri', 'target', target, 'release', 'bundle', 'vis-app.app'),
      join(targetDir, 'visx.app')
    );

    break;
  }

  case 'ios': {

    const targetDir = join(outputDir, 'aarch64-apple-ios');

    execSync(
      `npm run tauri ios build -- --config "${JSON.stringify(config).replace(/"/g, '\\')}" --export-method app-store-connect`,
      { stdio: 'inherit' }
    );

    await mkdir(targetDir);

    await copyFile(
      join('src-tauri', 'gen', 'apple', 'build', 'arm64', 'vis-app.ipa'),
      join(targetDir, 'visx.ipa')
    );

    break;
  }
}

if (uploadSentrySourcemaps)
  execSync(`sentry-cli sourcemaps upload --release ${releaseName} ${distDir}`, { stdio: 'inherit' });
