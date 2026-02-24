import {Injectable} from '@angular/core';
import {ConfirmModalComponent} from "../components/modals/confirm-modal.component";
import {NgbModal, NgbModalRef} from "@ng-bootstrap/ng-bootstrap";
import {ConfirmModalDelegate} from "../models/confirm-modal-delegate";
import {AlertModalComponent} from "../components/modals/alert-modal.component";

@Injectable({
  providedIn: 'root'
})
export class ModalService {

  constructor(private readonly ngbModal: NgbModal) {}

  alert(title: string, message: string) {

    const modal = this.ngbModal.open(AlertModalComponent);

    modal.componentInstance.title = title;
    modal.componentInstance.message = message;
  }

  confirm(title: string, message: string, delegate?: ConfirmModalDelegate, danger: boolean = false) {

    const modal = this.ngbModal.open(ConfirmModalComponent);

    modal.componentInstance.title = title;
    modal.componentInstance.message = message;
    modal.componentInstance.danger = danger;

    modal.result.then(
      (result) => {

        if (result == 'accept' && delegate?.accept)
          return delegate.accept();

        if (delegate?.deny)
          delegate.deny();
      },
      () => {

        if (delegate?.dismiss)
          delegate.dismiss();
      }
    );
  }

  readonly custom: (component: any, size?: ("sm" | "lg" | "xl")) => NgbModalRef =
    (component, size): NgbModalRef => this.ngbModal.open(component, { size: size ?? '' });

  readonly dismissAll: () => void = () => this.ngbModal.dismissAll();
}
