import Foundation
import AppKit

/// Call window controller for macOS
/// Replaces CallKit UI which is not available on macOS.
///
/// TODO: Implement when ready for macOS support
class CallWindowController: NSWindowController {

    // MARK: - Properties

    private var callId: String?
    private var callerName: String?
    private var isVideo: Bool = false

    // MARK: - Initialization

    convenience init(callId: String, callerName: String, isVideo: Bool) {
        // TODO: Create window programmatically or from XIB
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 400, height: 600),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Call - \(callerName)"
        window.center()

        self.init(window: window)
        self.callId = callId
        self.callerName = callerName
        self.isVideo = isVideo
    }

    override func windowDidLoad() {
        super.windowDidLoad()
        NSLog("[CallWindowController] TODO: Setup call UI")
        // TODO: Add call controls (mute, speaker, hangup, video toggle)
        // TODO: Add video preview views if isVideo
    }

    // MARK: - Call Actions

    func answerCall() {
        NSLog("[CallWindowController] TODO: Answer call")
        // TODO: Call LinphoneManager to accept call
    }

    func hangupCall() {
        NSLog("[CallWindowController] TODO: Hangup call")
        // TODO: Call LinphoneManager to end call
        window?.close()
    }

    func toggleMute() {
        NSLog("[CallWindowController] TODO: Toggle mute")
    }

    func toggleVideo() {
        NSLog("[CallWindowController] TODO: Toggle video")
    }
}
