import {ChatUser} from "./chat-user";
import {ChatMessage} from "./chat-message";

export interface Chat {
  id: number;
  name?: string;
  users: ChatUser[];
  messages: ChatMessage[];
  createdOn: string;
}
