// LinphoneBridgeLoader.m
// Forces LinphoneBridge initialization using Objective-C +load mechanism

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <PushKit/PushKit.h>
#import <objc/runtime.h>
#import <Intents/Intents.h>

// Forward declarations for LinphoneBridge class methods
@interface LinphoneBridge : NSObject
+ (void)setupSiriIntegration;
+ (instancetype)shared;
- (BOOL)handleSiriCallIntentWithUserActivity:(NSUserActivity *)userActivity;
- (BOOL)handleOpenURL:(NSURL *)url;
@end

// Store original implementation for chaining
static IMP _originalContinueUserActivityIMP = NULL;
static IMP _originalOpenURLIMP = NULL;
static BOOL _siriSwizzled = NO;
static BOOL _openURLSwizzled = NO;

// Our implementation that intercepts userActivity
static BOOL swizzled_continueUserActivity(id self, SEL _cmd, UIApplication *application, NSUserActivity *userActivity, void (^restorationHandler)(NSArray<id<UIUserActivityRestoring>> *)) {
    NSLog(@"[LinphoneBridgeLoader] [SIRI] Intercepted userActivity: %@", userActivity.activityType);

    // Handle Siri call intents
    if ([userActivity.activityType isEqualToString:@"it.duemilanet.visx.startCall"] ||
        [userActivity.activityType isEqualToString:@"INStartCallIntent"]) {

        NSLog(@"[LinphoneBridgeLoader] [SIRI] Handling startCall intent");

        // Call LinphoneBridge to handle the intent
        Class linphoneBridgeClass = NSClassFromString(@"LinphoneBridge");
        if (linphoneBridgeClass == nil) {
            linphoneBridgeClass = NSClassFromString(@"VISx.LinphoneBridge");
        }

        if (linphoneBridgeClass) {
            SEL sharedSelector = NSSelectorFromString(@"sharedInstance");
            if ([linphoneBridgeClass respondsToSelector:sharedSelector]) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
                id bridge = [linphoneBridgeClass performSelector:sharedSelector];
                SEL handleSelector = NSSelectorFromString(@"handleSiriCallIntentWithUserActivity:");
                if ([bridge respondsToSelector:handleSelector]) {
                    // Use NSInvocation for methods with object return
                    NSMethodSignature *sig = [bridge methodSignatureForSelector:handleSelector];
                    NSInvocation *inv = [NSInvocation invocationWithMethodSignature:sig];
                    [inv setSelector:handleSelector];
                    [inv setTarget:bridge];
                    [inv setArgument:&userActivity atIndex:2];
                    [inv invoke];

                    BOOL result;
                    [inv getReturnValue:&result];
                    if (result) {
                        NSLog(@"[LinphoneBridgeLoader] [SIRI] Call intent handled successfully");
                        return YES;
                    }
                }
#pragma clang diagnostic pop
            }
        }
    }

    // Call original implementation if it exists
    if (_originalContinueUserActivityIMP) {
        return ((BOOL (*)(id, SEL, UIApplication *, NSUserActivity *, void (^)(NSArray<id<UIUserActivityRestoring>> *)))_originalContinueUserActivityIMP)(self, _cmd, application, userActivity, restorationHandler);
    }

    return NO;
}

// Our implementation that intercepts openURL
static BOOL swizzled_openURL(id self, SEL _cmd, UIApplication *application, NSURL *url, NSDictionary<UIApplicationOpenURLOptionsKey, id> *options) {
    NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Intercepted URL: %@", url.absoluteString);

    // Handle visx:// URL scheme
    if ([url.scheme isEqualToString:@"visx"]) {
        NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Handling visx:// URL");

        // Call LinphoneBridge to handle the URL
        // Try multiple class name formats (Swift module naming)
        NSArray *classNames = @[
            @"LinphoneBridge",
            @"VISx.LinphoneBridge",
            @"vis_app.LinphoneBridge",
            @"vis_app_iOS.LinphoneBridge"
        ];

        Class linphoneBridgeClass = nil;
        for (NSString *className in classNames) {
            linphoneBridgeClass = NSClassFromString(className);
            if (linphoneBridgeClass) {
                NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Found class: %@", className);
                break;
            }
        }

        if (!linphoneBridgeClass) {
            NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] ERROR: LinphoneBridge class not found!");
        }

        if (linphoneBridgeClass) {
            SEL sharedSelector = NSSelectorFromString(@"sharedInstance");
            if ([linphoneBridgeClass respondsToSelector:sharedSelector]) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
                id bridge = [linphoneBridgeClass performSelector:sharedSelector];
                NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Got bridge instance: %@", bridge);

                SEL handleSelector = NSSelectorFromString(@"handleOpenURL:");
                if ([bridge respondsToSelector:handleSelector]) {
                    NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Calling handleOpenURL");
                    NSMethodSignature *sig = [bridge methodSignatureForSelector:handleSelector];
                    NSInvocation *inv = [NSInvocation invocationWithMethodSignature:sig];
                    [inv setSelector:handleSelector];
                    [inv setTarget:bridge];
                    [inv setArgument:&url atIndex:2];
                    [inv invoke];

                    BOOL result;
                    [inv getReturnValue:&result];
                    NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] handleOpenURL returned: %d", result);
                    if (result) {
                        NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] URL handled successfully");
                        return YES;
                    }
                } else {
                    NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] ERROR: handleOpenURL: selector not found");
                }
#pragma clang diagnostic pop
            } else {
                NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] ERROR: shared selector not found");
            }
        }
    }

    // Call original implementation if it exists
    if (_originalOpenURLIMP) {
        return ((BOOL (*)(id, SEL, UIApplication *, NSURL *, NSDictionary<UIApplicationOpenURLOptionsKey, id> *))_originalOpenURLIMP)(self, _cmd, application, url, options);
    }

    return NO;
}

@interface LinphoneBridgeLoader : NSObject
@end

@implementation LinphoneBridgeLoader

+ (void)load {
    NSLog(@"[LinphoneBridgeLoader] +load called");

    // CRITICAL: Swizzle as early as possible using dispatch_async to main queue
    // This runs immediately after the app delegate is set, before didFinishLaunching completes
    // On CarPlay cold start, userActivity arrives right after didFinishLaunching
    dispatch_async(dispatch_get_main_queue(), ^{
        NSLog(@"[LinphoneBridgeLoader] Main queue dispatch - attempting early swizzle");

        // Swizzle continueUserActivity ASAP for CarPlay cold start
        if (!_siriSwizzled) {
            [LinphoneBridgeLoader swizzleContinueUserActivity];
        }

        // Swizzle openURL for Share Extension URL scheme support
        if (!_openURLSwizzled) {
            [LinphoneBridgeLoader swizzleOpenURL];
        }
    });

    // Register observer for didFinishLaunching to initialize LinphoneBridge and Sentry
    // Also retry swizzling here as fallback if dispatch_async didn't have AppDelegate yet
    // VoIP push: PKPushRegistry MUST be registered in didFinishLaunching, not later
    // iOS delivers the push immediately after didFinishLaunching returns
    [[NSNotificationCenter defaultCenter] addObserverForName:UIApplicationDidFinishLaunchingNotification
                                                      object:nil
                                                       queue:[NSOperationQueue mainQueue]
                                                  usingBlock:^(NSNotification *note) {
        NSLog(@"[LinphoneBridgeLoader] App finished launching");

        // Retry swizzling if dispatch_async didn't have AppDelegate ready yet
        if (!_siriSwizzled) {
            NSLog(@"[LinphoneBridgeLoader] Retrying swizzle in didFinishLaunching");
            [LinphoneBridgeLoader swizzleContinueUserActivity];
        }
        if (!_openURLSwizzled) {
            [LinphoneBridgeLoader swizzleOpenURL];
        }

        // CRITICAL: Initialize LinphoneBridge FIRST (registers PKPushRegistry)
        // This MUST happen synchronously in didFinishLaunching, before returning
        // Otherwise iOS will deliver the push before PKPushRegistry is ready
        // Note: @objc(LinphoneBridge) in Swift exposes class without module prefix
        Class linphoneBridgeClass = NSClassFromString(@"LinphoneBridge");
        if (linphoneBridgeClass == nil) {
            // Fallback to module-prefixed names
            linphoneBridgeClass = NSClassFromString(@"VISx.LinphoneBridge");
        }
        if (linphoneBridgeClass == nil) {
            linphoneBridgeClass = NSClassFromString(@"vis_app.LinphoneBridge");
        }

        if (linphoneBridgeClass) {
            SEL selector = NSSelectorFromString(@"ensureInitialized");
            if ([linphoneBridgeClass respondsToSelector:selector]) {
                NSLog(@"[LinphoneBridgeLoader] Calling ensureInitialized for VoIP push support");
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
                [linphoneBridgeClass performSelector:selector];
#pragma clang diagnostic pop
                NSLog(@"[LinphoneBridgeLoader] LinphoneBridge initialized (PKPushRegistry ready)");
            }
        } else {
            NSLog(@"[LinphoneBridgeLoader] LinphoneBridge class not found!");
        }

        // Initialize Sentry for crash reporting (matching Android's VISxApplication.onCreate)
        // Note: @objc(SentryManager) in Swift exposes class without module prefix
        Class sentryManagerClass = NSClassFromString(@"SentryManager");
        if (sentryManagerClass == nil) {
            // Fallback to module-prefixed names
            sentryManagerClass = NSClassFromString(@"VISx.SentryManager");
        }
        if (sentryManagerClass == nil) {
            sentryManagerClass = NSClassFromString(@"vis_app.SentryManager");
        }
        if (sentryManagerClass) {
            SEL sharedSelector = NSSelectorFromString(@"sharedInstance");
            if ([sentryManagerClass respondsToSelector:sharedSelector]) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Warc-performSelector-leaks"
                id sharedInstance = [sentryManagerClass performSelector:sharedSelector];
                SEL initSelector = NSSelectorFromString(@"initialize");
                if ([sharedInstance respondsToSelector:initSelector]) {
                    [sharedInstance performSelector:initSelector];
                    NSLog(@"[LinphoneBridgeLoader] SentryManager initialized");
                }
#pragma clang diagnostic pop
            }
        } else {
            NSLog(@"[LinphoneBridgeLoader] SentryManager class not found (Sentry SDK not installed)");
        }
    }];
}

+ (void)swizzleContinueUserActivity {
    if (_siriSwizzled) {
        NSLog(@"[LinphoneBridgeLoader] [SIRI] Already swizzled, skipping");
        return;
    }
    _siriSwizzled = YES;

    id appDelegate = [UIApplication sharedApplication].delegate;
    if (!appDelegate) {
        NSLog(@"[LinphoneBridgeLoader] [SIRI] No AppDelegate, cannot swizzle");
        return;
    }

    Class appDelegateClass = object_getClass(appDelegate);
    SEL originalSelector = @selector(application:continueUserActivity:restorationHandler:);

    // Check if the method exists
    Method originalMethod = class_getInstanceMethod(appDelegateClass, originalSelector);

    if (originalMethod) {
        // Save original implementation for chaining
        _originalContinueUserActivityIMP = method_getImplementation(originalMethod);

        // Replace with our implementation
        method_setImplementation(originalMethod, (IMP)swizzled_continueUserActivity);
        NSLog(@"[LinphoneBridgeLoader] [SIRI] Swizzled existing continueUserActivity method");
    } else {
        // Add the method if it doesn't exist
        const char *types = "B@:@@?"; // BOOL return, id self, SEL, UIApplication*, NSUserActivity*, block
        class_addMethod(appDelegateClass, originalSelector, (IMP)swizzled_continueUserActivity, types);
        NSLog(@"[LinphoneBridgeLoader] [SIRI] Added continueUserActivity method");
    }
}

+ (void)swizzleOpenURL {
    if (_openURLSwizzled) {
        NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Already swizzled, skipping");
        return;
    }
    _openURLSwizzled = YES;

    id appDelegate = [UIApplication sharedApplication].delegate;
    if (!appDelegate) {
        NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] No AppDelegate, cannot swizzle");
        return;
    }

    Class appDelegateClass = object_getClass(appDelegate);
    SEL originalSelector = @selector(application:openURL:options:);

    // Check if the method exists
    Method originalMethod = class_getInstanceMethod(appDelegateClass, originalSelector);

    if (originalMethod) {
        // Save original implementation for chaining
        _originalOpenURLIMP = method_getImplementation(originalMethod);

        // Replace with our implementation
        method_setImplementation(originalMethod, (IMP)swizzled_openURL);
        NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Swizzled existing openURL method");
    } else {
        // Add the method if it doesn't exist
        const char *types = "B@:@@?"; // BOOL return, id self, SEL, UIApplication*, NSURL*, NSDictionary*
        class_addMethod(appDelegateClass, originalSelector, (IMP)swizzled_openURL, types);
        NSLog(@"[LinphoneBridgeLoader] [URL_SCHEME] Added openURL method");
    }
}

@end
