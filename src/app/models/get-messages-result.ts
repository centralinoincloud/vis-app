import {ChatMessage} from "./chat-message";

export interface GetMessagesResult {
  messages: ChatMessage[];
  first: boolean;
}
