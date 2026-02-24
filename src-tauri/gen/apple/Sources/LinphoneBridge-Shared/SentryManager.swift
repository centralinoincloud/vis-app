// SentryManager.swift
// Sentry crash reporting manager for iOS (matching Android's implementation)

import Foundation
#if canImport(Sentry)
import Sentry
#endif

/// Manages Sentry crash reporting initialization and configuration
/// Matches Android's VISxApplication.initializeSentry() behavior
/// Note: @objc(SentryManager) exposes this class to ObjC without module prefix
@objc(SentryManager) final class SentryManager: NSObject {

    @objc static let shared = SentryManager()

    private var isInitialized = false

    private override init() {
        super.init()
    }

    /// Initialize Sentry crash reporting
    /// Call this early in app lifecycle (from LinphoneBridgeLoader)
    ///
    /// Features (matching Android):
    /// - Automatic crash reporting (Swift/ObjC)
    /// - ANR detection (watchdog timeout)
    /// - Breadcrumbs for debugging
    @objc func initialize() {
        guard !isInitialized else {
            NSLog("[SentryManager] Already initialized")
            return
        }

        #if canImport(Sentry)
        let dsn = SentryConfig.dsn

        guard !dsn.isEmpty else {
            NSLog("[SentryManager] SENTRY_DSN not configured, crash reporting disabled")
            return
        }

        do {
            SentrySDK.start { options in
                options.dsn = dsn

                // ANR detection (matching Android's 5 second threshold)
                options.enableAppHangTracking = true
                options.appHangTimeoutInterval = 5.0

                // Breadcrumbs (matching Android's 100 max)
                options.maxBreadcrumbs = 100

                // Debug level for diagnostics
                options.diagnosticLevel = .warning

                // Enable automatic session tracking
                options.enableAutoSessionTracking = true

                // Capture HTTP client errors
                options.enableCaptureFailedRequests = true

                // Enable out of memory detection
                options.enableWatchdogTerminationTracking = true
            }

            isInitialized = true
            NSLog("[SentryManager] Sentry initialized for crash reporting (ANR + OOM enabled)")
        } catch {
            NSLog("[SentryManager] Failed to initialize Sentry: \(error.localizedDescription)")
        }
        #else
        NSLog("[SentryManager] Sentry SDK not available - add via SPM to enable crash reporting")
        NSLog("[SentryManager] In Xcode: File > Add Package Dependencies > https://github.com/getsentry/sentry-cocoa")
        #endif
    }

    /// Add a breadcrumb for debugging
    func addBreadcrumb(category: String, message: String, level: String = "info") {
        #if canImport(Sentry)
        let crumb = Breadcrumb()
        crumb.category = category
        crumb.message = message
        crumb.level = SentryLevel(rawValue: level) ?? .info
        SentrySDK.addBreadcrumb(crumb)
        #endif
    }

    /// Capture an error manually
    func captureError(_ error: Error) {
        #if canImport(Sentry)
        SentrySDK.capture(error: error)
        #endif
    }

    /// Capture a message manually
    func captureMessage(_ message: String) {
        #if canImport(Sentry)
        SentrySDK.capture(message: message)
        #endif
    }
}
