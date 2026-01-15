import {DateTime} from "luxon";

export interface ChatMessageViewModel {
  id: number;
  chatId: number;
  content: string;
  htmlContent: string;
  userName: string;
  createdOn?: DateTime;
  createdOnTimestamp?: number;
  userId?: number;
  status?: string;
}
