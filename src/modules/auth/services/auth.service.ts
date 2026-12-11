import { Inject, Injectable } from '@nestjs/common';
import { reply, InputBody, AuthenticatedUser } from '../../../common/http.js';
import User from "../../users/models/user.model.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { PasswordResetMailer } from "./send-email.js";
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isValidNewPassword, newPasswordMessage } from '../policies/password-policy.js';

const codeLifetimeMs = 10 * 60 * 1000;
const resendIntervalMs = 60 * 1000;
const maxAttempts = 5;

function resetDigest(nonce: string, code: string): string {
  return createHmac('sha256', process.env.JWT_SECRET)
    .update('password-reset:' + nonce + ':' + code)
    .digest('hex');
}

@Injectable()
export class AuthService {
  constructor(@Inject(PasswordResetMailer) private readonly mailer: PasswordResetMailer) {}

  async signup(body: InputBody) {
    const { username, email, password } = body;

    if (!username || !email || !password) {
      return reply(400, { success: false, message: "Please enter all fields" });
    }

    try {
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return reply(400, { success: false, message: "User already exists" });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(password, salt);

      const defaultProfile = {
        name: username,
        avatar: "https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_1280.png", // Replace with the actual URL of the default avatar image
        bio: "This is a default bio"
      };

      const newUser = new User({ username, email, passwordHash, profile: defaultProfile });
      await newUser.save();

      const token = jwt.sign({ id: newUser._id, tokenVersion: newUser.tokenVersion }, process.env.JWT_SECRET);

      return reply(201, { success: true, token, user: newUser });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: "Internal Server Error" });
    }
  }

  async signin(body: InputBody) {
    const { email, password } = body;

    if (!email || !password) {
      return reply(400, { success: false, message: "Please enter all fields" });
    }

    try {
      const user = await User.findOne({ email });
      if (!user) {
        return reply(400, { success: false, message: "Invalid credentials" });
      }

      if (user.isBanned) {
        const admin = await User.findOne({ role: 'ADMIN' });
        const adminContact = admin ? admin.email : 'administrator';

        return reply(403, {
          success: false,
          message: `Your account has been banned. Please contact administrator at ${adminContact}`
        });
      }

      const isMatch = await bcrypt.compare(password, user.passwordHash);
      if (!isMatch) {
        return reply(400, { success: false, message: "Invalid credentials" });
      }

      const lastLogin = new Date();
      const update = await User.updateOne(
        { _id: user._id, passwordHash: user.passwordHash, isBanned: { $ne: true } },
        { $set: { lastLogin } },
      );
      if (update.matchedCount !== 1) {
        return reply(400, { success: false, message: 'Invalid credentials' });
      }
      user.lastLogin = lastLogin;

      const token = jwt.sign({ id: user._id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);

      return reply(200, { success: true, token, user });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: "Internal Server Error" });
    }
  }

  async forgotPassword(body: InputBody) {
    if (typeof body.email !== 'string' || !body.email.trim()) {
      return reply(400, { success: false, message: 'Email is required' });
    }

    const email = body.email.trim();
    const accepted = { success: true, message: 'If the account exists, a verification code will be sent' };
    try {
      const now = new Date();
      const code = randomBytes(3).toString('hex');
      const nonce = randomBytes(16).toString('hex');
      const user = await User.findOneAndUpdate({
        email,
        isBanned: { $ne: true },
        $or: [
          { 'passwordReset.issuedAt': { $exists: false } },
          { 'passwordReset.issuedAt': { $lte: new Date(now.getTime() - resendIntervalMs) } },
        ],
      }, {
        $set: {
          passwordReset: {
            nonce, digest: resetDigest(nonce, code), issuedAt: now,
            expiresAt: new Date(now.getTime() + codeLifetimeMs), attempts: 0,
          },
        },
      });

      if (user) {
        try {
          await this.mailer.sendCode(email, code);
        } catch {
          console.error('Password reset email could not be sent');
          await User.updateOne(
            { _id: user._id, 'passwordReset.nonce': nonce },
            { $set: { 'passwordReset.expiresAt': new Date() } },
          );
        }
      }
      return reply(200, accepted);
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Internal Server Error' });
    }
  }

  async resetPassword(body: InputBody) {
    const { email, code, newPassword } = body;
    const invalidCode = reply(400, { success: false, message: 'Invalid verification code' });
    if (typeof email !== 'string' || !email.trim() || typeof code !== 'string' || !code.trim()) {
      return invalidCode;
    }
    if (!isValidNewPassword(newPassword)) {
      return reply(400, { success: false, message: newPasswordMessage });
    }

    try {
      const user = await User.findOne({ email: email.trim(), isBanned: { $ne: true } })
        .select('+passwordReset');
      const pending = user?.passwordReset;
      if (!pending || pending.attempts >= maxAttempts || pending.expiresAt <= new Date()) {
        return invalidCode;
      }

      const suppliedDigest = resetDigest(pending.nonce, code.trim().toLowerCase());
      const activeReset = {
        _id: user._id,
        email: user.email,
        isBanned: { $ne: true },
        'passwordReset.nonce': pending.nonce,
        'passwordReset.attempts': { $lt: maxAttempts },
      };
      const expected = Buffer.from(pending.digest, 'hex');
      const supplied = Buffer.from(suppliedDigest, 'hex');
      if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
        await User.updateOne(
          { ...activeReset, 'passwordReset.expiresAt': { $gt: new Date() } },
          { $inc: { 'passwordReset.attempts': 1 } },
        );
        return invalidCode;
      }

      const passwordHash = await bcrypt.hash(newPassword, 10);
      const result = await User.updateOne(
        { ...activeReset, 'passwordReset.expiresAt': { $gt: new Date() } },
        { $set: { passwordHash, updatedAt: new Date() }, $inc: { tokenVersion: 1 }, $unset: { passwordReset: 1 } },
      );
      return result.modifiedCount === 1
        ? reply(200, { success: true, message: 'Password reset successfully' })
        : invalidCode;
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Internal Server Error' });
    }
  }

  async checkToken(user: AuthenticatedUser) {
    return reply(200, { success: true, message: 'Token is valid', user });
  }
}
