import {ChatMessageViewModel} from "./chat-message-view-model";
import {ChatUserViewModel} from "./chat-user-view-model";
import {DateTime} from "luxon";

export interface ChatViewModel {
  id: number;
  name?: string;
  messages: ChatMessageViewModel[];
  label: string;
  user?: ChatUserViewModel;
  otherUsers: ChatUserViewModel[];
  lastMessageUserName: string;
  lastMessageContent: string;
  lastMessageOwn: boolean;
  lastMessageCreatedOn?: DateTime;
  lastMessageCreatedOnTimestamp?: number;
  latestMessagesLoaded?: boolean;
  firstMessageLoaded?: boolean;
  message?: string;
  canAdmin?: boolean;
  editingName?: boolean;
  selectedFile?: File;
}
