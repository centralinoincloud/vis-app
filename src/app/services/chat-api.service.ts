import {Injectable} from '@angular/core';
import {Observable} from "rxjs";
import {VisChatApiService} from "./vis-chat-api.service";
import {Chat} from "../models/chat";
import {HttpParams} from "@angular/common/http";
import {GetMessagesResult} from "../models/get-messages-result";
import {ChatUserRole} from "../models/chat-user-role";
import {ChatUser} from "../models/chat-user";

const ROUTE: string = 'api/v1/chats';

@Injectable({
  providedIn: 'root'
})
export class ChatApiService {

  constructor(private readonly visChatApiService: VisChatApiService) {}

  readonly getChats: () => Observable<Chat[]> = () => this.visChatApiService.get<Chat[]>(ROUTE);

  readonly addChat: (userIds: number[]) => Observable<Chat> =
    userIds => this.visChatApiService.post<Chat>(ROUTE, { userIds });

  readonly deleteChat: (id: number) => Observable<any> =
    id => this.visChatApiService.delete(`${ROUTE}/${id}`);

  readonly addChatUser: (id: number, userId: number, role?: ChatUserRole) => Observable<ChatUser> =
    (id, userId, role = ChatUserRole.User) =>
      this.visChatApiService.post<ChatUser>(`${ROUTE}/${id}/users`, { userId, role });

  readonly updateChatUser: (id: number, userId: number, role: ChatUserRole) => Observable<any> =
    (id, userId, role) => this.visChatApiService.put(`${ROUTE}/${id}/users/${userId}`, { role });

  readonly deleteChatUser: (id: number, userId: number) => Observable<any> =
    (id, userId) => this.visChatApiService.delete(`${ROUTE}/${id}/users/${userId}`);

  getMessages(id: number, beforeId?: number): Observable<GetMessagesResult> {

    let params = new HttpParams();

    if (beforeId)
      params = params.set('beforeId', beforeId);

    return this.visChatApiService.get<GetMessagesResult>(`${ROUTE}/${id}/messages`, { params });
  };

  readonly sendMessage: (chatId: number, message: string) => Observable<any> =
    (chatId, message) => this.visChatApiService.post(`${ROUTE}/${chatId}/messages`, { message });

  readonly deleteMessage: (id: number, messageId: number) => Observable<any> =
    (id, messageId) => this.visChatApiService.delete(`${ROUTE}/${id}/messages/${messageId}`);

  readonly setLastRead: (id: number) => Observable<any> =
    id => this.visChatApiService.put(`${ROUTE}/${id}/lastread`);
}
