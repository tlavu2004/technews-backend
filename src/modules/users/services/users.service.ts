import bcrypt from 'bcrypt';
import { isValidNewPassword, newPasswordMessage } from '../../auth/policies/password-policy.js';
import mongoose from 'mongoose';
import { Injectable } from '@nestjs/common';
import { reply, QueryParams, RouteParams, InputBody, AuthenticatedUser } from '../../../common/http.js';
import User from "../models/user.model.js";
import Post from "../../posts/models/post.model.js";
import Category from "../../categories/models/category.model.js";
import Tag from "../../tags/models/tag.model.js";
import { notifyRecipient } from '../../notifications/events/notification-events.js';
import Notification from "../../notifications/models/notification.model.js";

@Injectable()
export class UsersService {
  async getUsers(query: QueryParams) {
    try {
      const page = parseInt(query.page) || 1;
      const limit = parseInt(query.limit) || 10;
      const search = query.search || '';

      // Tạo query tìm kiếm
      const searchQuery = {
        $or: [
          { username: { $regex: search, $options: 'i' } },
          { email: { $regex: search, $options: 'i' } },
          { 'profile.name': { $regex: search, $options: 'i' } }
        ]
      };

      // Đếm tổng số items
      const totalItems = await User.countDocuments(searchQuery);

      // Tính toán skip và lấy data
      const skip = (page - 1) * limit;
      const users = await User.find(searchQuery)
        .sort({ username: 1 })
        .skip(skip)
        .limit(limit)
        .select('-passwordHash');

      // Tính tổng số trang
      const totalPages = Math.ceil(totalItems / limit);

      return reply(200, {
        success: true,
        data: users,
        pagination: {
          currentPage: page,
          totalPages,
          totalItems,
          limit
        }
      });

    } catch (error) {
      console.error('Error in getUsers:', error);
      return reply(500, {
        success: false,
        message: 'Error loading accounts'
      });
    }
  }

  async changePassword(body: InputBody, user: AuthenticatedUser) {
    const { currentPassword, newPassword } = body;
    if (typeof currentPassword !== 'string' || !currentPassword) {
      return reply(400, { success: false, message: 'Current password is required' });
    }
    if (!isValidNewPassword(newPassword)) {
      return reply(400, { success: false, message: newPasswordMessage });
    }

    try {
      if (!await bcrypt.compare(currentPassword, user.passwordHash)) {
        return reply(400, { success: false, message: 'Incorrect current password' });
      }
      const passwordHash = await bcrypt.hash(newPassword, 10);
      const updated = await User.updateOne(
        { _id: user._id, passwordHash: user.passwordHash, isBanned: { $ne: true } },
        { $set: { passwordHash, updatedAt: new Date() }, $inc: { tokenVersion: 1 }, $unset: { passwordReset: 1 } },
      );
      if (updated.modifiedCount !== 1) {
        return reply(401, { success: false, message: 'Session expired, please login again', isExpired: true });
      }
      return reply(200, { success: true, message: 'Password changed successfully' });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Internal Server Error' });
    }
  }

  async getUserById(params: RouteParams) {
    const { id } = params;

    try {
      const user = await User.findById(id);
      if (!user) {
        return reply(404, { success: false, message: 'User not found' });
      }
      return reply(200, { success: true, data: user });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async updateUser(params: RouteParams, body: InputBody) {
    const { id } = params;
    const { username, email, profile } = body;

    try {
      const fields: Record<string, string> = {};
      if (typeof username === 'string') fields.username = username;
      if (typeof email === 'string') fields.email = email;
      for (const field of ['name', 'bio', 'avatar'] as const) {
        if (typeof profile?.[field] === 'string') fields['profile.' + field] = profile[field];
      }
      const updatedUser = await User.findByIdAndUpdate(id, { $set: fields }, { new: true });
      return reply(200, { success: true, data: updatedUser });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async deleteUser(params: RouteParams) {
    const { id } = params;

    try {
      const deleted = await User.findOneAndDelete({ _id: id, role: { $ne: 'ADMIN' } });
      if (!deleted) {
        const admin = await User.exists({ _id: id, role: 'ADMIN' });
        if (admin) return reply(403, { success: false, message: 'Cannot delete admin users' });
        return reply(404, { success: false, message: 'User not found' });
      }
      return reply(200, { success: true, message: 'User deleted' });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async toggleFollow(params: RouteParams, user: AuthenticatedUser) {
    const { id } = params;
    if (!mongoose.isObjectIdOrHexString(id)) {
      return reply(404, { success: false, message: 'User not found' });
    }
    if (user._id.equals(id)) {
      return reply(400, { success: false, message: 'You cannot follow yourself' });
    }

    try {
      const result = await mongoose.connection.transaction(async (session) => {
        const target = await User.findById(id).session(session);
        const actor = await User.findById(user._id).session(session);
        if (!target || !actor) {
          return reply(404, { success: false, message: 'User not found' });
        }

        const isFollowing = actor.following.some(followedId => followedId.equals(target._id));
        if (isFollowing) {
          await User.updateOne({ _id: actor._id }, { $pull: { following: target._id } }, { session });
          await User.updateOne({ _id: target._id }, { $pull: { followers: actor._id } }, { session });
          return reply(200, { success: true, message: 'User unfollowed successfully' });
        }

        await User.updateOne({ _id: actor._id }, { $addToSet: { following: target._id } }, { session });
        await User.updateOne({ _id: target._id }, { $addToSet: { followers: actor._id } }, { session });
        await new Notification({
          userId: target._id,
          message: `User ${actor.username} started following you.`,
          type: 'FOLLOW',
          url: `/user/${actor._id}`,
        }).save({ session });

        return { ...reply(200, { success: true, message: 'User followed successfully' }), recipient: target._id };
      });
      if ('recipient' in result && result.recipient) notifyRecipient(result.recipient);
      return result;
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async toggleBanUser(params: RouteParams) {
    try {

      const user = await User.findById(params.id);
      if (!user) {
        return reply(404, { success: false, message: 'User not found' });
      }

      // Kiểm tra không cho phép ban ADMIN
      if (user.role === 'ADMIN') {
        return reply(403, {
          success: false,
          message: 'Cannot ban admin users'
        });
      }

      // Toggle trạng thái và lưu vào database
      user.isBanned = !user.isBanned;
      user.updatedAt = new Date();
      await user.save();

      return reply(200, {
        success: true,
        message: user.isBanned ? 'User has been banned' : 'User has been unbanned',
        isBanned: user.isBanned
      });
    } catch (error) {
      console.error('Server error:', error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async toggleRole(params: RouteParams) {
    try {
      const user = await User.findById(params.id);

      if (!user) {
        return reply(404, {
          success: false,
          message: 'User not found'
        });
      }

      // Không cho phép thay đổi role của ADMIN
      if (user.role === 'ADMIN') {
        return reply(403, {
          success: false,
          message: 'Cannot change role of an admin'
        });
      }

      // Chỉ toggle giữa USER và MANAGER
      const newRole = user.role === 'USER' ? 'MANAGER' : 'USER';
      await User.findByIdAndUpdate(user._id, { role: newRole });

      return reply(200, {
        success: true,
        message: `User has been ${newRole === 'MANAGER' ? 'promoted to Manager' : 'demoted to User'}`,
        user: { ...user.toJSON(), role: newRole }
      });
    } catch (error) {
      console.error('Error in toggleRole:', error);
      return reply(500, {
        success: false,
        message: 'Error updating role'
      });
    }
  }

  async getStatistics() {
      try {
            try {
              const totalUsers = await User.countDocuments();

              const totalPosts = await Post.countDocuments();

              const totalCategories = await Category.countDocuments();

              const totalTags = await Tag.countDocuments();

              const adminCount = await User.countDocuments({ role: 'ADMIN' });
              const managerCount = await User.countDocuments({ role: 'MANAGER' });
              const userCount = await User.countDocuments({ role: 'USER' });
              const bannedCount = await User.countDocuments({ isBanned: true });

              const approvedCount = await Post.countDocuments({ status: 'APPROVED' });
              const pendingCount = await Post.countDocuments({ status: 'PENDING' });
              const rejectedCount = await Post.countDocuments({ status: 'REJECTED' });

              const stats = {
                  totalUsers,
                  totalPosts,
                  totalCategories,
                  totalTags,
                  userStats: {
                      admin: adminCount,
                      manager: managerCount,
                      user: userCount,
                      banned: bannedCount
                  },
                  postStats: {
                      approved: approvedCount,
                      pending: pendingCount,
                      rejected: rejectedCount
                  }
              };


              return reply(200, {
                  success: true,
                  data: stats
              });

          } catch (dbError) {
              console.error('Database Error:', dbError);  // Debug log
              throw new Error(`Database operation failed: ${dbError.message}`);
          }

      } catch (error) {
          console.error('Error in getStatistics:', error);
          return reply(500, {
              success: false,
              message: 'Error fetching statistics',
              error: error.message
          });
      }
  }

  async getRegistrationStats(query: QueryParams) {
    try {
      const { range } = query;
      let startDate = new Date();
      let endDate = new Date();

      // Thiết lập khoảng thời gian
      switch (range) {
        case 'week':
          startDate.setDate(startDate.getDate() - 7);
          break;
        case 'month':
          startDate.setMonth(startDate.getMonth() - 1);
          break;
        case 'year':
          startDate.setFullYear(startDate.getFullYear() - 1);
          break;
        default:
          startDate.setDate(startDate.getDate() - 7);
      }

      // Lấy dữ liệu từ database
      const users = await User.find({
        createdAt: {
          $gte: startDate,
          $lte: endDate
        }
      }).select('createdAt');

      // Tạo map đếm số đăng ký theo ngày
      const registrationMap = {};
      users.forEach(user => {
        const dateStr = user.createdAt.toISOString().split('T')[0];
        registrationMap[dateStr] = (registrationMap[dateStr] || 0) + 1;
      });

      // Tạo mảng đầy đủ các ngày
      const registrations = [];
      const currentDate = new Date(startDate);

      while (currentDate <= endDate) {
        const dateStr = currentDate.toISOString().split('T')[0];
        registrations.push({
          date: dateStr,
          count: registrationMap[dateStr] || 0
        });
        currentDate.setDate(currentDate.getDate() + 1);
      }


      return reply(200, {
        success: true,
        data: {
          registrations: registrations
        }
      });

    } catch (error) {
      console.error('Error in getRegistrationStats:', error);
      return reply(500, {
        success: false,
        message: 'Error fetching registration statistics'
      });
    }
  }

  async getPostStats(query: QueryParams) {
    try {
      const { range } = query;
      let startDate = new Date();

      switch (range) {
        case 'week':
          startDate.setDate(startDate.getDate() - 7);
          break;
        case 'month':
          startDate.setMonth(startDate.getMonth() - 1);
          break;
        case 'year':
          startDate.setFullYear(startDate.getFullYear() - 1);
          break;
        default:
          startDate.setDate(startDate.getDate() - 7);
      }

      const postStats = await Post.aggregate([
        {
          $match: {
            createdAt: { $gte: startDate }
          }
        },
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ]);

      const formattedStats = {
        approved: 0,
        pending: 0,
        rejected: 0
      };

      postStats.forEach(stat => {
        if (stat._id && formattedStats.hasOwnProperty(stat._id.toLowerCase())) {
          formattedStats[stat._id.toLowerCase()] = stat.count;
        }
      });

      return reply(200, {
        success: true,
        data: {
          postStats: formattedStats
        }
      });

    } catch (error) {
      console.error('Error in getPostStats:', error);
      return reply(500, {
        success: false,
        message: 'Error fetching post statistics'
      });
    }
  }
}
