/**
 * SIP Native Service
 *
 * Wrapper for native SIP commands via Linphone SDK.
 * Uses Tauri plugin system on all platforms:
 *
 * - Android: Tauri plugin (Rust -> Kotlin -> Linphone SDK)
 * - iOS: Tauri plugin (Rust -> Swift -> Linphone SDK)
 * - Windows: Tauri plugin (Rust -> Linphone SDK)
 *
 * The native code reads credentials from:
 * - Android: SecureStorage (EncryptedSharedPreferences)
 * - iOS: Keychain
 * - Windows: Windows Credential Manager
 */

import { Injectable } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';

@Injectable({
  providedIn: 'root'
})
export class SipNativeService {

  /**
   * Register all SIP lines from secure storage
   *
   * Native code will:
   * 1. Read credentials from SecureStorage (Android) or Keychain (iOS)
   * 2. Initialize Linphone SDK if needed
   * 3. Register each line found
   */
  async registerFromStorage(): Promise<void> {
    await invoke('plugin:sip|register_from_storage');
  }

  /**
   * Unregister all SIP lines
   */
  async unregisterAll(): Promise<void> {
    await invoke('plugin:sip|unregister_all');
  }

  /**
   * Shutdown Linphone SDK
   */
  async shutdown(): Promise<void> {
    await invoke('plugin:sip|shutdown_core');
  }

  /**
   * Check and register a single SIP line
   *
   * @param lineNumber Line number to check/register
   * @returns Status: "registered" | "not_registered" | "registering"
   */
  async checkAndRegisterLine(lineNumber: string): Promise<'registered' | 'not_registered' | 'registering'> {
    const result = await invoke<string>('plugin:sip|check_and_register_line', { lineNumber });
    return result as 'registered' | 'not_registered' | 'registering';
  }

  /**
   * Make an outgoing call using Linphone SDK
   *
   * @param number Number to call
   * @param lineUsername SIP line username (e.g., "tenant-phoneId-lineNumber")
   * @param displayName Display name for the callee (optional)
   * @param withVideo If true, make a video call (default: false)
   * @param fromAngular Indicates call originated from Angular (default: true)
   * @returns true if call started, false otherwise
   */
  async makeCall(
    number: string,
    lineUsername: string,
    displayName?: string,
    withVideo: boolean = false,
    fromAngular: boolean = true
  ): Promise<boolean> {
    try {
      const result = await invoke<boolean>('plugin:sip|make_call', {
        number,
        lineUsername,
        displayName: displayName ?? number,
        withVideo,
        fromAngular
      });
      return result;
    } catch (error) {
      console.error('[SipNativeService] makeCall failed:', error);
      return false;
    }
  }

  /**
   * Request current registration states
   *
   * Re-broadcasts current state for all registered accounts.
   * Frontend receives these as sipRegistrationState events.
   */
  async requestRegistrationStates(): Promise<void> {
    try {
      console.log('[SipNativeService] Requesting registration states...');
      await invoke('plugin:sip|request_registration_states');
      console.log('[SipNativeService] Request sent');
    } catch (error) {
      console.error('[SipNativeService] requestRegistrationStates failed:', error);
    }
  }
}
