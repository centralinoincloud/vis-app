import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
    id("org.jetbrains.kotlin.plugin.serialization") version "2.2.21"
    id("com.google.gms.google-services")
    // SENTRY_LOGCAT: Enable logcat instrumentation for crash reports
    id("io.sentry.android.gradle")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// SENTRY_ANDROID: Read .env file for SENTRY_DSN
// Added by Claude Code on 2025-12-02
val envProperties = Properties().apply {
  val envFile = file("../../../../.env")
  if (envFile.exists()) {
    envFile.inputStream().use { load(it) }
  }
}

val sentryDsn = envProperties.getProperty("SENTRY_DSN", "")

android {
    compileSdk = 36
    namespace = "it.duemilanet.visx"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "it.duemilanet.visx"
        minSdk = 28
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
      // SENTRY_ANDROID: Expose SENTRY_DSN to Kotlin code via BuildConfig
      // Added by Claude Code on 2025-12-02
      buildConfigField("String", "SENTRY_DSN", "\"$sentryDsn\"")

    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            isMinifyEnabled = true
            proguardFiles(
                *fileTree(".") { include("**/*.pro") }
                    .plus(getDefaultProguardFile("proguard-android-optimize.txt"))
                    .toList().toTypedArray()
            )
        }
    }
    kotlinOptions {
        jvmTarget = "1.8"
    }
    buildFeatures {
        buildConfig = true
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
    implementation(platform("com.google.firebase:firebase-bom:34.3.0"))
    implementation("com.google.firebase:firebase-messaging")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    implementation(files("libs/linphone-sdk.aar"))
    implementation("androidx.core:core-telecom:1.0.1")
    implementation("androidx.media:media:1.7.0")
    implementation("io.coil-kt.coil3:coil:3.3.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.3.0")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("io.sentry:sentry-android:8.32.0")
    implementation("io.sentry:sentry-android-ndk:8.32.0")
}

// SENTRY_LOGCAT: Configure logcat instrumentation for crash reports
// This captures Log.* calls as breadcrumbs in crash reports
// Added by Claude Code on 2025-12-02
sentry {
    autoUploadProguardMapping = false  // Disable mapping upload for dev builds

    tracingInstrumentation {
        enabled = true

        logcat {
            enabled = true
            minLevel = io.sentry.android.gradle.instrumentation.logcat.LogcatLevel.DEBUG
        }
    }
}

apply(from = "tauri.build.gradle.kts")