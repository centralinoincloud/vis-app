# VIS X

The official cross-platform softphone app for VIS - Centralino in Cloud.

Built with Tauri, Angular and linphone-sdk.

## Prerequisites

- node >= 22
- rustc >= 1.77
- [linphone-sdk](https://gitlab.linphone.org/BC/public/linphone-sdk) >= 5.4

### Windows

- Microsoft C++ Build Tools
- Windows SDK

### Android

- JDK >= 17
- Android SDK
- Android NDK

### macOS

- Xcode Command Line Tools

### iOS

- Xcode
- Cocoapods

## Setup

Copy the sample .env file:

```shell
cp .env.sample .env
```

Set the default values for our cloud platform:

```dotenv
DOMAIN=centralinoincloud.it
VIS_API_URL=https://api.centralinoincloud.it
VIS_CHAT_API_URL=https://api.chat.centralinoincloud.it
VIS_CHAT_WS_URL=wss://api.chat.centralinoincloud.it
```

Install dependencies:

```shell
npm install
```

Build plugins:

```shell
npm run build:plugins
```

### Windows

Add the Windows x86_64 target:

```shell
rustup target add x86_64-pc-windows-msvc
```

Set the Windows SDK path env var:

```dotenv
WINDOWS_SDK_PATH="C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64"
```

Download or build the linphone-sdk and set the env var:

```dotenv
LINPHONE_WIN_SDK_PATH=path/to/linphone-sdk/win64
```

### Android

Add the Android ARM64 target:

```shell
rustup target add aarch64-linux-android
```

Set the JAVA_HOME and ANDROID_HOME env vars:

```dotenv
JAVA_HOME="C:\\Program Files\\Java\\jdk-17"
ANDROID_HOME="C:\\Users\\USER\\AppData\\Local\\Android\\Sdk"
```

Copy Linphone SDK .aar to:

```
src-tauri/gen/android/app/libs/linphone-sdk.aar
```

### iOS

Add the iOS ARM64 target:

```shell
rustup target add aarch64-apple-ios
```

Copy Linphone SDK .xcframework to:

```
src-tauri/gen/apple/Frameworks
```

### OpenH264

On desktop platforms, H264 encoding/decoding is provided by the OpenH264 library.

The OpenH264 library is distributed by Cisco and cannot be bundled with the app due to patent requirements.

The user will be prompted to accept the license agreement and download the library on first launch.

Set the download URL using these env vars:

```dotenv
LINPHONE_WIN_OPENH264_URL="https://ciscobinary.openh264.org/openh264-2.5.1-win64.dll.bz2"
LINPHONE_MACOS_OPENH264_URL="https://ciscobinary.openh264.org/libopenh264-2.5.1-mac-arm64.dylib.bz2"
```

The app has been tested with OpenH264 v2.5.1.

## Run

```shell
# desktop
npm run tauri dev

# mobile
npm run tauri {android|ios} dev
```

## Build

```shell
# desktop
npm run tauri build

# mobile
npm run tauri {android|ios} build
```

## Release

To create a release use the make:release script:

```shell
npm run make:release {windows|android|macos|ios}
```

the script will:

- Generate a unique build hash
- Build the Angular frontend
- Inject Sentry Debug IDs into sourcemaps
- Build the Tauri app for the selected platform
- If the build is successful, upload the sourcemaps to Sentry

The artifacts will be placed under `release/vis-app@VERSION_BUILD-HASH`.

To upload the sourcemaps to Sentry, you need to set the following env vars:

```dotenv
SENTRY_URL
SENTRY_ORG
SENTRY_PROJECT
SENTRY_AUTH_TOKEN
```

### Windows

An unsigned .msix package (`RELEASE_DIR/TARGET/visx.msix`) will be built for Microsoft Store publishing.

You will also find the loose application files under `RELEASE_DIR/TARGET/files`.

### Android

An unsigned app bundle will be built (`RELEASE_DIR/TARGET/visx.aab`).

To generate the signed app bundle required for Google Play Store, you need to set the following env vars:

```dotenv
SIGNING_KEY_PATH=path/to/your/keystore
SIGNING_KEY_ALIAS
SIGNING_KEY_STORE_PASS
SIGNING_KEY_PASS
```

You will find the signed app bundle at `RELEASE_DIR/TARGET/visx-signed.aab`.

## License

Released under the [GNU General Public License v3.0](https://choosealicense.com/licenses/gpl-3.0/).

## Contact

VIS - Centralino in Cloud - [info@centralinoincloud.it](mailto:info@centralinoincloud.it)
