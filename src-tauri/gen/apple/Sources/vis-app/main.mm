#include "bindings/bindings.h"
#import <Foundation/Foundation.h>
#import <objc/runtime.h>

int main(int argc, char * argv[]) {
    @autoreleasepool {
        NSLog(@"[main.mm] Starting VISx app");

        // CRITICAL: Initialize LinphoneBridge BEFORE Tauri starts
        // This ensures PKPushRegistry is registered early for VoIP push
        Class linphoneBridgeClass = NSClassFromString(@"LinphoneBridge");
        if (linphoneBridgeClass) {
            SEL selector = NSSelectorFromString(@"ensureInitialized");
            if ([linphoneBridgeClass respondsToSelector:selector]) {
                NSLog(@"[main.mm] Calling LinphoneBridge.ensureInitialized()");
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
                [linphoneBridgeClass performSelector:selector];
#pragma clang diagnostic pop
                NSLog(@"[main.mm] LinphoneBridge initialized, PKPushRegistry ready");
            } else {
                NSLog(@"[main.mm] LinphoneBridge class found but no ensureInitialized method");
            }
        } else {
            NSLog(@"[main.mm] LinphoneBridge class not found!");
        }

        // Initialize Sentry for crash reporting
        Class sentryManagerClass = NSClassFromString(@"SentryManager");
        if (sentryManagerClass) {
            SEL sharedSelector = NSSelectorFromString(@"shared");
            if ([sentryManagerClass respondsToSelector:sharedSelector]) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
                id sharedInstance = [sentryManagerClass performSelector:sharedSelector];
                SEL initSelector = NSSelectorFromString(@"initialize");
                if ([sharedInstance respondsToSelector:initSelector]) {
                    [sharedInstance performSelector:initSelector];
                    NSLog(@"[main.mm] SentryManager initialized");
                }
#pragma clang diagnostic pop
            }
        }

        NSLog(@"[main.mm] Starting Tauri app");
        ffi::start_app();
    }
    return 0;
}
