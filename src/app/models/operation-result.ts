export interface OperationResult<T> {
  success: boolean;
  error?: string;
  element?: T;
}
