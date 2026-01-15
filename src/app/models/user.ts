import {Phone} from "./phone";
import {UserRole} from "./user-role";

export interface User {
  id: number;
  username: string;
  tenantId: number;
  role: UserRole;
  tfaEnabled: boolean;
  phones: Phone[];
  firstName: string;
  lastName: string;
  email: string;
  mobilePhone: string;
  mainLineNumber?: string;
  image?: string;
  imageUrl?: string;
}
