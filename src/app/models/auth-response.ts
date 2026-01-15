export interface AuthResponse {
  id: number;
  token: string;
  refreshToken: string;
  tfaChecked: boolean;
  mustChangePassword: boolean;
  mustEnableTFA: boolean;
}
