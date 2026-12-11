import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import type User from '../modules/users/models/user.model.js';

// Legacy payloads vary by endpoint and include both JSON and multipart values.
export type InputBody = Record<string, any>;
export type RouteParams = Record<string, string>;
export type QueryParams = Record<string, string>;
export type UploadedImage = Pick<Express.Multer.File, 'path' | 'filename'>;

export type AuthenticatedUser = InstanceType<typeof User>;

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().user,
);

export function reply<T>(status: number, body: T) {
  return { status, body };
}

export function sendResult(response: Response, result: { status: number; body: unknown }) {
  response.status(result.status);
  return result.body;
}
