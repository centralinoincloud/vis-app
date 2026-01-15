export interface Environment {
  domain: string;
  visApiUrl: string;
  visChatApiUrl: string;
  visChatWsUrl: string;
  msStoreAppId?: string;
  sentryDsn?: string;
  buildHash?: string;
}
