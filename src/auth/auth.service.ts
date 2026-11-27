import { Injectable } from '@nestjs/common';
import { reply, InputBody, AuthenticatedUser } from '../common/http.js';
import User from "../models/userModel.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { sendEmail } from "./send-email.js";
import crypto from "crypto";

@Injectable()
export class AuthService {
  private readonly verificationCodes = new Map<string, string>();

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

      const token = jwt.sign({ id: newUser._id }, process.env.JWT_SECRET);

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

      // Update lastLogin field
      user.lastLogin = new Date();
      await user.save();

      const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET);

      return reply(200, { success: true, token, user });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: "Internal Server Error" });
    }
  }

  async forgotPassword(body: InputBody) {
    const { email } = body;

    try {
      const user = await User.findOne({ email });
      if (!user) {
        return reply(400, { success: false, message: "User not found" });
      }

      const code = crypto.randomBytes(3).toString('hex');
      this.verificationCodes.set(email, code);

      await sendEmail(email, 'Password Reset Verification Code', `Your verification code is: ${code}`);

      return reply(200, { success: true, message: "Verification code sent" });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: "Internal Server Error" });
    }
  }

  async resetPassword(body: InputBody) {
    const { email, code, newPassword } = body;

    try {
      const storedCode = this.verificationCodes.get(email);
      if (!storedCode || storedCode !== code) {
        return reply(400, { success: false, message: "Invalid verification code" });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(newPassword, salt);

      await User.updateOne({ email }, { passwordHash });

      this.verificationCodes.delete(email);

      return reply(200, { success: true, message: "Password reset successfully" });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: "Internal Server Error" });
    }
  }

  async checkToken(user: AuthenticatedUser) {
    return reply(200, { success: true, message: 'Token is valid', user });
  }
}
