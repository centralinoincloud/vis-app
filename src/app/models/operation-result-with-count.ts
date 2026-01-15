import {OperationResult} from "./operation-result";

export interface OperationResultWithCount<T> extends OperationResult<T> {
  elementsCount: number;
}
