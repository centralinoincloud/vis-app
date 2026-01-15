import {ChatMessage} from "./chat-message";

export interface ChatFile {
  id: number;
  messageId: number;
  message?: ChatMessage;
  uuid: string;
  fileName: string;
  createdOn: string;
}
