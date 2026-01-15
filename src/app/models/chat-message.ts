import {Chat} from "./chat";
import {ChatFile} from "./chat-file";

export interface ChatMessage {
  id: number;
  chatId: number;
  chat?: Chat;
  userId: number;
  content: string;
  files: ChatFile[];
  createdOn: string;
}
