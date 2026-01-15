import {ChatUserRole} from "./chat-user-role";
import {User} from "./user";

export interface ChatUserViewModel {
  userId: number;
  name: string;
  role: ChatUserRole;
  lastReadTimestamp: number;
  user?: User;
}
