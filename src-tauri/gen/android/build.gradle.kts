buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath("com.android.tools.build:gradle:8.13.1")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.21")
        classpath("com.google.gms:google-services:4.4.4")
        // SENTRY_LOGCAT: Gradle plugin for logcat instrumentation in crash reports
        classpath("io.sentry:sentry-android-gradle-plugin:4.14.1")
    }
}

allprojects {
    repositories {
        google()
        mavenCentral()
        maven {
            name = "linphone.org maven repository"
            url = uri("https://download.linphone.org/maven_repository")
            content {
                includeGroup("org.linphone")
            }
        }
    }
}

tasks.register("clean").configure {
    delete("build")
}
