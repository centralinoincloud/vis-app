# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# VIS X - Keep BiometricHelper class and its methods (called from Rust via JNI)
-keep class it.duemilanet.visx.BiometricHelper { *; }
-keep class it.duemilanet.visx.BiometricHelper$Companion { *; }

# VIS X - Keep other app classes used by Rust plugins
-keep class it.duemilanet.visx.SecureStorage { *; }
-keep class it.duemilanet.visx.SecureStorage$Companion { *; }
-keep class it.duemilanet.visx.LocalizedStrings { *; }
-keep class it.duemilanet.visx.VISxApplication { *; }
-keep class it.duemilanet.visx.MainActivity { *; }
-keep class it.duemilanet.visx.LinphoneManager { *; }
-keep class it.duemilanet.visx.LinphoneManager$Companion { *; }
-keep class it.duemilanet.visx.VoIPRegistrationService { *; }
-keep class it.duemilanet.visx.FCMService { *; }
-keep class it.duemilanet.visx.CallNotificationReceiver { *; }
-keep class it.duemilanet.visx.NotificationActionReceiver { *; }
-keep class it.duemilanet.visx.VISxConnectionService { *; }
-keep class it.duemilanet.visx.VISxConnection { *; }

# VIS X - Keep Linphone SDK classes
-keep class org.linphone.** { *; }

# Keep AndroidX Biometric classes
-keep class androidx.biometric.** { *; }

# Keep AndroidX Security classes (EncryptedSharedPreferences)
-keep class androidx.security.crypto.** { *; }