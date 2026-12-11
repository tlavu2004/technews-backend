import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import jwt from 'jsonwebtoken';
import User from '../modules/users/models/user.model.js';
import Post from '../modules/posts/models/post.model.js';
import type { AuthenticatedRequest } from './http.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const token = header?.split(' ')[1];
    if (!token) {
      throw new HttpException({ success: false, message: 'No token provided' }, 401);
    }

    let tokenVersion: unknown;
    let user: InstanceType<typeof User> | null;
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET) as jwt.JwtPayload;
      user = await User.findById(decoded.id);
      tokenVersion = decoded.tokenVersion ?? 0;
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        throw new HttpException({
          success: false,
          message: 'Token has expired, please login again',
          isExpired: true,
        }, 401);
      }
      throw new HttpException({ success: false, message: 'Invalid token' }, 401);
    }

    if (!user) {
      throw new HttpException({ success: false, message: 'User not found' }, 404);
    }
    if (tokenVersion !== (user.tokenVersion ?? 0)) {
      throw new HttpException({ success: false, message: 'Session expired, please login again', isExpired: true }, 401);
    }
    if (user.isBanned) {
      throw new HttpException({ success: false, message: 'Your account has been banned' }, 403);
    }
    request.user = user;
    return true;
  }
}

@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.headers.authorization === undefined) return true;
    return super.canActivate(context);
  }
}

@Injectable()
export class UserSelfGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { params, user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (typeof params.id === 'string' && user?._id.equals(params.id)) return true;
    throw new HttpException({ success: false, message: 'Access denied. Account owner required.' }, 403);
  }
}

@Injectable()
export class CheckTokenHeaderGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { headers } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (/^Bearer [^ ]+$/.test(headers.authorization ?? '')) return true;
    throw new HttpException({ success: false, message: 'Token is not valid' }, 401);
  }
}

@Injectable()
export class AdminOrManagerGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (user?.role === 'ADMIN' || user?.role === 'MANAGER') return true;
    throw new HttpException({
      success: false,
      message: 'Access denied. Admin or Manager role required.',
    }, 403);
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (user?.role === 'ADMIN') return true;
    throw new HttpException({ success: false, message: 'Access denied. Admin only.' }, 403);
  }
}

@Injectable()
export class PostAuthorGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const { params, user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (typeof params.id !== 'string' || !isValidObjectId(params.id)) {
      throw new HttpException({ success: false, message: 'Invalid Post ID' }, 404);
    }
    let post: InstanceType<typeof Post> | null;
    try {
      post = await Post.findOne({ _id: params.id, isDeleted: { $ne: true } });
    } catch (error) {
      throw new HttpException({ success: false, message: 'Server Error', error: error.message }, 500);
    }
    if (!post) {
      throw new HttpException({ success: false, message: 'Post not found' }, 404);
    }
    if (post.authorId.equals(user._id) || user.role === 'ADMIN' || user.role === 'MANAGER') return true;
    throw new HttpException({
      success: false,
      message: 'Access denied, only the author, admin, or manager can manage this post',
    }, 403);
  }
}
