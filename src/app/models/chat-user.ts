import {Chat} from "./chat";
import {ChatUserRole} from "./chat-user-role";

export interface ChatUser {
  id: number;
  chatId: number;
  chat?: Chat;
  userId: number;
  role: ChatUserRole;
  createdOn: string;
  lastRead: string;
}
