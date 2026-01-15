import {PresenceStatus} from "../models/presence-status";

export const presenceColor: (status: PresenceStatus | null | undefined) => string | null = status => {

  switch (status) {
    case PresenceStatus.Available:
      return 'success';
    case PresenceStatus.Away:
      return 'warning';
    case PresenceStatus.Busy:
    case PresenceStatus.Unavailable:
    case PresenceStatus.DoNotDisturb:
      return 'danger';
    case PresenceStatus.Unknown:
      return 'secondary';
    default:
      return null;
  }
}
