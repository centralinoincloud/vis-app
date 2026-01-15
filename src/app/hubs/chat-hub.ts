import {EventEmitter, Injectable} from "@angular/core";
import {ChatMessage} from "../models/chat-message";
import {Chat} from "../models/chat";
import {ChatUser} from "../models/chat-user";
import {Hub} from "./hub";
import {environment} from "../../main";

@Injectable({
  providedIn: 'root'
})
export class ChatHub extends Hub {

  protected override readonly url: string = `${environment.visChatWsUrl}/hubs/v1/chat`;

  readonly onChatAdded: EventEmitter<Chat> = new EventEmitter<Chat>();
  readonly onChatUpdated: EventEmitter<Chat> = new EventEmitter<Chat>();
  readonly onChatDeleted: EventEmitter<Chat> = new EventEmitter<Chat>();
  readonly onChatUserAdded: EventEmitter<ChatUser> = new EventEmitter<ChatUser>();
  readonly onChatUserUpdated: EventEmitter<ChatUser> = new EventEmitter<ChatUser>();
  readonly onChatUserDeleted: EventEmitter<ChatUser> = new EventEmitter<ChatUser>();
  readonly onMessageAdded: EventEmitter<ChatMessage> = new EventEmitter<ChatMessage>();
  readonly onMessageDeleted: EventEmitter<ChatMessage> = new EventEmitter<ChatMessage>();

  protected override readonly setupListeners: () => void = () => {

    this.connection?.on('chat_added', chat => this.onChatAdded.emit(chat));
    this.connection?.on('chat_updated', chat => this.onChatUpdated.emit(chat));
    this.connection?.on('chat_removed', chat => this.onChatDeleted.emit(chat));
    this.connection?.on('chat_user_added', chatUser => this.onChatUserAdded.emit(chatUser));
    this.connection?.on('chat_user_updated', chatUser => this.onChatUserUpdated.emit(chatUser));
    this.connection?.on('chat_user_removed', chatUser => this.onChatUserDeleted.emit(chatUser));
    this.connection?.on('message_added', message => this.onMessageAdded.emit(message));
    this.connection?.on('message_removed', message => this.onMessageDeleted.emit(message));
  };

  protected override readonly onConnected: () => Promise<void> | undefined = () =>
    this.connection?.send('subscribe');
}
