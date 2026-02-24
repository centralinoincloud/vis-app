import {Language} from "./language";
import {WindowAnchor} from "./window-anchor";
import {NotificationPosition} from "./notification-position";
import {MediaCodec} from "./media-codec";

export interface Settings {
  language: Language;
  darkMode: boolean;
  overrideSipServer: boolean;
  overrideSipServerValue: string | null;
  floatingWindow: boolean;
  floatingWindowOffset: number;
  floatingWindowAnchor: WindowAnchor;
  audioInputDeviceId: string | null;
  audioOutputDeviceId: string | null;
  videoInputDeviceId: string | null;
  ringerDeviceId: string | null;
  notificationsDeviceId: string | null;
  anonymousCalls: boolean;
  chatNotifications: boolean;
  callNotifications: boolean;
  lostCallNotifications: boolean;
  callPickupNotifications: boolean;
  disableAllNotifications: boolean;
  notificationsVolume: number;
  notificationsPosition: NotificationPosition;
  audioCodecs: MediaCodec[];
  videoCodecs: MediaCodec[];
  downloadOpenH264ModalShown: boolean;
  ipv6Enabled: boolean;
  showDebugEnabled: boolean;
  searchContacts: boolean;
  searchUsers: boolean;
  searchLines: boolean;
  searchDepartments: boolean;
  searchSpeedDials: boolean;
  searchDevice: boolean;
}
