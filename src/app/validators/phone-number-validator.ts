import {ValidatorFn, Validators} from "@angular/forms";

export const phoneNumberPattern: RegExp = /^\+?\d+$/;

export const phoneNumberValidator: ValidatorFn = Validators.pattern(phoneNumberPattern);
