import {Injectable, Signal, signal, WritableSignal} from "@angular/core";
import {RawSipMessage} from "../models/raw-sip-message";
import {SipMessage} from "../models/sip-message";
import {SipCall} from "../models/sip-call";

@Injectable({
    providedIn: 'root'
})
export class DebugService {

    private readonly _sipMessages: WritableSignal<{ rawMessage: RawSipMessage, message?: SipMessage }[]> =
        signal<{ rawMessage: RawSipMessage, message?: SipMessage }[]>([]);

    private readonly _sipCalls: WritableSignal<SipCall[]> = signal<SipCall[]>([]);

    get rawSipMessages(): Signal<{ rawMessage: RawSipMessage, message?: SipMessage }[]> {
        return this._sipMessages.asReadonly();
    }

    get sipCalls(): Signal<SipCall[]> {
        return this._sipCalls.asReadonly();
    }

    addSipMessage(rawMessage: RawSipMessage, message?: SipMessage) {

        if (!this._sipMessages().find(_message => _message.rawMessage.id == rawMessage.id))
            this._sipMessages.update(messages => [...messages, { rawMessage, message }]);

        if (message) {

            this._sipCalls.update(calls => {

                if (calls.find(call => call.id == message.callId))
                    return calls.map(call => {

                        if (call.id == message.callId && !call.messages.find(_message => _message.id == message.id))
                            call.messages.push(message);

                        return call;
                    });

                return [...calls, { id: message.callId, messages: [message] }];
            });
        }
    }

    readonly clearMessages: () => void = () => this._sipMessages.set([]);

    readonly clearCalls: () => void = () => this._sipCalls.set([]);

    cleanup() {

        const after = (new Date().getTime() - 86400000);

        this._sipMessages.update(messages =>
            messages.filter(message => message.rawMessage.time >= after));

        this._sipCalls.update(calls =>
            calls.filter(call => call.messages.find(message => message.time >= after)));
    }
}
