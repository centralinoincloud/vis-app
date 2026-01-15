import {ValidatorFn, Validators} from "@angular/forms";

export const passwordValidator: ValidatorFn = Validators.pattern(
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@#$!%*?&^\-_]).{8,}$/);

export const validatePassword = (value: string): { key: string, value: boolean }[] => [
  { key: 'lenght', value: value.length >= 8 && value.length <= 15 },
  { key: 'number', value: !!value.match(/\d/) },
  { key: 'uppercase', value: !!value.match(/[A-Z]/) },
  { key: 'lowercase', value: !!value.match(/[a-z]/) },
  { key: 'special', value: !!value.match(/[@#$!%*?&^\-_]/) }
];
