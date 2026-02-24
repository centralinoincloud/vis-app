// Guest JavaScript API per tauri-plugin-sip
// Questo file fornisce l'interfaccia TypeScript per chiamare i comandi del plugin

import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';

export interface RegisterRequest {
  ws_server_url: string;
  username: string;
  password: string;
  domain: string;
  fcm_token?: string;
}

export interface RegistrationStateEvent {
  code: number;
  reason: string;
}

/**
 * Inizializza il core SIP (Linphone SDK)
 * Chiamare una volta all'avvio dell'applicazione
 */
export async function initCore(): Promise<void> {
  await invoke('plugin:sip|sip_init_core');
}

/**
 * Registra una linea SIP
 * @param request - Parametri di registrazione
 */
export async function registerLine(request: RegisterRequest): Promise<void> {
  await invoke('plugin:sip|sip_register_line', { request });
}

/**
 * Deregistra la linea SIP corrente
 */
export async function unregisterLine(): Promise<void> {
  await invoke('plugin:sip|sip_unregister_line');
}

/**
 * Shutdown del core SIP
 * Chiamare alla chiusura dell'applicazione
 */
export async function shutdownCore(): Promise<void> {
  await invoke('plugin:sip|sip_shutdown_core');
}

/**
 * Ascolta gli eventi di cambio stato della registrazione
 * @param callback - Funzione chiamata quando cambia lo stato
 * @returns Funzione per rimuovere il listener
 */
export async function onRegistrationState(
  callback: (event: RegistrationStateEvent) => void
): Promise<UnlistenFn> {
  return await listen<RegistrationStateEvent>('sip://registration-state', (event) => {
    callback(event.payload);
  });
}
