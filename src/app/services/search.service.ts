import {computed, effect, Injectable, Signal} from '@angular/core';
import {ContactSearchItem} from "../models/contact-search-item";
import {CacheService} from "./cache.service";
import {NumberType} from "../models/number-type";
import {NumberParentType} from "../models/number-parent-type";
import {DEFAULT_USER_IMAGE} from "./user-api.service";
import {isMobile} from "../common/tauri-utils";
import {emit} from "@tauri-apps/api/event";

// Device contacts bridge interface
// Android: synchronous methods returning boolean/string
// iOS: asynchronous methods returning Promise<boolean>/Promise<any[]>
declare global {
  interface Window {
    DeviceContacts?: {
      hasPermission(): boolean | Promise<boolean>;
      searchContacts(query: string, limit?: number): string | Promise<any[]>;
      requestPermission(): boolean | Promise<boolean>;
    };
  }
}

@Injectable({
  providedIn: 'root'
})
export class SearchService {

  readonly contactSearchItems: Signal<ContactSearchItem[]> = computed<ContactSearchItem[]>(() => {

    const contacts = this.cacheService.contacts();

    const users = this.cacheService.users();

    const lines = this.cacheService.lines();

    const departments = this.cacheService.departments();

    const speedDials = this.cacheService.speedDials();

    return [
      ...contacts
        .filter(contact => contact.phone?.trim())
        .map(contact => ({
          name: contact.name,
          type: NumberType.Phone,
          typeLabel: 'Telefono',
          parentType: NumberParentType.Contact,
          parentId: contact.id,
          number: contact.phone!,
          searchString: `${contact.name} ${contact.company}`
        })),
      ...contacts
        .filter(contact => contact.phone2?.trim())
        .map(contact => ({
          name: contact.name,
          type: NumberType.Phone,
          typeLabel: 'Telefono 2',
          parentType: NumberParentType.Contact,
          parentId: contact.id,
          number: contact.phone2!,
          searchString: `${contact.name} ${contact.company}`
        })),
      ...contacts
        .filter(contact => contact.mobile?.trim())
        .map(contact => ({
          name: contact.name,
          type: NumberType.Mobile,
          typeLabel: 'Cellulare',
          parentType: NumberParentType.Contact,
          parentId: contact.id,
          number: contact.mobile!,
          searchString: `${contact.name} ${contact.company}`
        })),
      ...users
        .filter(user => user.mainLineNumber)
        .map(user => ({
          name: `${user.firstName} ${user.lastName}`,
          type: NumberType.Line,
          typeLabel: 'Interno',
          parentType: NumberParentType.User,
          parentId: user.id,
          number: user.mainLineNumber!.toString(),
          username: user.username,
          imageUrl: user.imageUrl ?? DEFAULT_USER_IMAGE,
          searchString: `${user.firstName} ${user.lastName}`
        })),
      ...users
        .filter(user => user.mobilePhone?.trim())
        .map(user => ({
          name: `${user.firstName} ${user.lastName}`,
          type: NumberType.Mobile,
          typeLabel: 'Cellulare',
          parentType: NumberParentType.User,
          parentId: user.id,
          number: user.mobilePhone,
          username: user.username,
          imageUrl: user.imageUrl ?? DEFAULT_USER_IMAGE,
          searchString: `${user.firstName} ${user.lastName}`
        })),
      ...lines
        .filter(line => !users.find(user => user.mainLineNumber == line.number.toString()))
        .map(line => ({
          name: line.name,
          type: NumberType.Line,
          typeLabel: 'Linea',
          parentType: NumberParentType.Line,
          parentId: line.id,
          number: line.number.toString(),
          searchString: line.name
        })),
      ...departments
        .filter(department => department.answeringGroup && !!department.answeringNumber)
        .map(department => ({
          name: department.name,
          type: NumberType.Department,
          typeLabel: 'Reparto',
          parentType: NumberParentType.Department,
          parentId: department.id,
          number: department.answeringNumber!,
          searchString: department.name
        })),
      ...speedDials.map(speedDial => ({
        name: `*${speedDial.position} - ${speedDial.name}`,
        type: NumberType.Phone,
        typeLabel: 'Selezione rapida',
        parentType: NumberParentType.SpeedDial,
        parentId: speedDial.id,
        number: speedDial.number,
        searchString: speedDial.name
      }))
    ].sort((a, b) => a.name > b.name ? 1 : -1);
  });

  constructor(private readonly cacheService: CacheService) {

    if (!isMobile) {
      effect(() => emit<ContactSearchItem[]>('contact_search_items', this.contactSearchItems()));
    } else {

      effect(() => {
        (window as any).__contactSearchItems = this.contactSearchItems();
        console.log('[SearchService] Exposed', this.contactSearchItems().length, 'contacts to window.__contactSearchItems');
      });
    }
  }

  /**
   * Search device contacts via native bridge (Android and iOS).
   * Returns ContactSearchItem[] with source='device' for device contacts.
   * @param query Search query (min 2 characters, or empty to get all)
   * @param limit Maximum results (default 50)
   * @param loadAll If true, bypass 2-char minimum and load all contacts
   */
  async searchDeviceContacts(query: string, limit: number = 50, loadAll: boolean = false): Promise<ContactSearchItem[]> {
    if (!isMobile) {
      return [];
    }

    // Check if DeviceContacts bridge is available
    if (!window.DeviceContacts) {
      console.log('[SearchService] DeviceContacts bridge not available');
      return [];
    }

    // Min 2 characters for search (unless loadAll is true)
    if (!loadAll && query.length < 2) {
      return [];
    }

    try {
      console.log('[SearchService] Searching device contacts for:', query);

      // Call native bridge - handles both sync (Android) and async (iOS)
      const result = window.DeviceContacts.searchContacts(query, limit);

      let deviceContacts: Array<{
        name: string;
        number: string;
        photoUri: string | null;
        source: string;
        numberType?: string;  // "Cellulare", "Casa", "Lavoro", etc.
      }>;

      if (result instanceof Promise) {
        // iOS: async result (already parsed array)
        deviceContacts = await result;
      } else {
        // Android: sync JSON string
        deviceContacts = JSON.parse(result);
      }

      console.log('[SearchService] Found', deviceContacts.length, 'device contacts');

      // Convert to ContactSearchItem format
      const items: ContactSearchItem[] = deviceContacts.map(contact => ({
        name: contact.name,
        type: NumberType.Mobile,
        typeLabel: contact.numberType || 'Telefono',
        parentType: NumberParentType.DeviceContact,
        parentId: 0,
        number: contact.number,
        searchString: contact.name,
        imageUrl: contact.photoUri ?? undefined,
        source: 'device'
      }));

      return items;
    } catch (e) {
      console.error('[SearchService] Error searching device contacts:', e);
      return [];
    }
  }

  /**
   * Check if device contacts permission is granted (Android and iOS).
   */
  async hasDeviceContactsPermission(): Promise<boolean> {
    if (!isMobile || !window.DeviceContacts) {
      return false;
    }
    const result = window.DeviceContacts.hasPermission();
    if (result instanceof Promise) {
      return await result;
    }
    return result;
  }

  /**
   * Request device contacts permission (Android and iOS).
   * Returns true if permission was granted, false otherwise.
   */
  async requestDeviceContactsPermission(): Promise<boolean> {
    if (!isMobile || !window.DeviceContacts) {
      return false;
    }
    const result = window.DeviceContacts.requestPermission();
    if (result instanceof Promise) {
      return await result;
    }
    return result;
  }
}
