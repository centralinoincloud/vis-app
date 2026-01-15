import {countryCallingCodes} from "./country-calling-codes";

export const callNumberPattern: RegExp = /^\+?[\d*#]+$/;

export const sanitizePhoneNumber: (number: string) => string = number =>
  number.trim().replace(/[^\d+#*]/g, '');

export const comparePhoneNumbers: (a: string, b: string) => boolean = (a, b) =>
  !a || !b ? false : a.length == b.length ? a == b : a.includes('+') && !b.includes('+')
    ? !!countryCallingCodes.find(ccd => a == `+${ccd.code}${b}`)
    : !a.includes('+') && b.includes('+')
      ? !!countryCallingCodes.find(ccd => b == `+${ccd.code}${a}`) : false;
