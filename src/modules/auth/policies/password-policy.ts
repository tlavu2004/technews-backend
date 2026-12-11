export const newPasswordMessage = 'New password must contain at least 8 characters and at most 72 UTF-8 bytes';

export function isValidNewPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && Buffer.byteLength(value, 'utf8') <= 72;
}
