export interface ConfirmModalDelegate {
  accept?: () => void;
  deny?: () => void;
  dismiss?: () => void;
}
