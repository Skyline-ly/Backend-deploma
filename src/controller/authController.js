import asyncHandler from "express-async-handler";
import User from "../model/user.js";
import Session from "../model/session.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { sendEmail, generateOtp} from "../util/sendEmail.js";

const ACCESS_EXPIRES = "15m";
const REFRESH_EXPIRES = "7d";
const REFRESH_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const OTP_EXPIRES_MS = 10 * 60 * 1000;
const LOGIN_CHALLENGE_EXPIRES_MS = 15 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

const signAccessToken = (user) =>
  jwt.sign(
    { id: user._id, role: user.role },
    process.env.ACCESS_JWT,
    { expiresIn: ACCESS_EXPIRES }
  );

const signRefreshToken = (user, sessionId) =>
  jwt.sign(
    { id: user._id, role: user.role },
    process.env.REFRESH_JWT,
    {
      expiresIn: REFRESH_EXPIRES,
      jwtid: sessionId,
    }
  );

const generateSessionId = () => crypto.randomUUID();

function createEmailLoginChallenge(user) {
  const challengeToken = crypto.randomBytes(32).toString("hex");
  user.emailLoginChallengeHash = crypto
    .createHash("sha256")
    .update(challengeToken)
    .digest("hex");
  user.emailLoginChallengeExpiresAt = new Date(
    Date.now() + LOGIN_CHALLENGE_EXPIRES_MS
  );
  return challengeToken;
}

function isValidEmailLoginChallenge(user, challengeToken) {
  if (
    typeof challengeToken !== "string" ||
    !user.emailLoginChallengeHash ||
    !user.emailLoginChallengeExpiresAt ||
    user.emailLoginChallengeExpiresAt.getTime() <= Date.now()
  ) {
    return false;
  }

  const expectedHash = Buffer.from(user.emailLoginChallengeHash, "hex");
  const suppliedHash = Buffer.from(
    crypto.createHash("sha256").update(challengeToken).digest("hex"),
    "hex"
  );
  return (
    expectedHash.length === suppliedHash.length &&
    crypto.timingSafeEqual(expectedHash, suppliedHash)
  );
}

const setRefreshCookie = (res, refreshToken) => {
  const isProduction = process.env.NODE_ENV === "production";

  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
    maxAge: REFRESH_MAX_AGE,
  });
};

const clearRefreshCookie = (res) => {
  const isProduction = process.env.NODE_ENV === "production";

  res.clearCookie("refreshToken", {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  });
};

async function createAuthenticatedSession(user, req, res) {
  const accessToken = signAccessToken(user);
  const sessionId = generateSessionId();
  const refreshToken = signRefreshToken(user, sessionId);
  const refreshTokenHash = await bcrypt.hash(refreshToken, 10);

  await Session.create({
    user: user._id,
    sessionId,
    refreshTokenHash,
    userAgent: req.headers["user-agent"] || null,
    ip: req.ip || null,
    expiresAt: new Date(Date.now() + REFRESH_MAX_AGE),
  });

  setRefreshCookie(res, refreshToken);

  return {
    accessToken,
    user: {
      id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      sellerStatus: user.sellerStatus,
      isVerified: user.isVerified,
    },
  };
}

async function issueOtpEmail(user, purpose) {
  const otp = generateOtp(6);
  const hash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + OTP_EXPIRES_MS);

  if (purpose === "verify") {ƒ
    user.emailOtpHash = hash;
    user.emailOtpExpiresAt = expiresAt;
    user.emailOtpAttempts = 0;
  } else {
    user.resetOtpHash = hash;
    user.resetOtpExpiresAt = expiresAt;
    user.resetOtpAttempts = 0;
  }

  await user.save();

  const subject =
    purpose === "verify"
      ? "Verify your email — OTP code"
      : "Reset your password — OTP code";

  const text = `Your OTP code is: ${otp}\nIt expires in 10 minutes.`;

  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.6">
      <h2>${purpose === "verify" ? "Email Verification" : "Password Reset"}</h2>
      <p>Your OTP code is:</p>
      <h1 style="letter-spacing:4px">${otp}</h1>
      <p>This code expires in <strong>10 minutes</strong>.</p>
    </div>
  `;

  await sendEmail({ to: user.email, subject, text, html });

  return otp;
}

export const register = asyncHandler(async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || !email || !password) {
    return res.status(400).json({
      success: false,
      message: "All fields are required",
    });
  }

  if (typeof password !== "string" || password.length < 8) {
    return res.status(400).json({
      success: false,
      message: "Password must be at least 8 characters",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsername = username.trim().toLowerCase();

  const existingUser = await User.findOne({
    $or: [{ email: normalizedEmail }, { username: normalizedUsername }],
  });

  if (existingUser) {
    return res.status(409).json({
      success: false,
      message: "Email or username already exists",
    });
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await User.create({
    username: normalizedUsername,
    email: normalizedEmail,
    password: hashedPassword,
    role: "customer",
    sellerStatus: "none",
    isVerified: false,
  });

  const challengeToken = createEmailLoginChallenge(user);
  await user.save();
  await issueOtpEmail(user, "verify");

  return res.status(201).json({
    success: true,
    message: "Registration successful. Verify your email to sign in.",
    data: {
      email: user.email,
      isVerified: false,
      challengeToken,
    },
  });
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const { email, otp, challengeToken } = req.body;

  if (
    typeof email !== "string" ||
    typeof otp !== "string" ||
    typeof challengeToken !== "string" ||
    !email.trim() ||
    !/^\d{6}$/.test(otp.trim())
  ) {
    return res.status(400).json({
      success: false,
      message: "Email, a six-digit OTP, and a login verification session are required",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();

  const user = await User.findOne({ email: normalizedEmail }).select(
    "+emailOtpHash +emailOtpExpiresAt +emailOtpAttempts +emailLoginChallengeHash +emailLoginChallengeExpiresAt"
  );

  if (!user) {
    return res.status(404).json({ success: false, message: "User not found" });
  }

  if (!isValidEmailLoginChallenge(user, challengeToken)) {
    return res.status(400).json({
      success: false,
      message: "Login verification expired. Please sign in again.",
    });
  }

  if (!user.emailOtpHash || !user.emailOtpExpiresAt) {
    return res.status(400).json({
      success: false,
      message: "No OTP requested. Please resend OTP.",
    });
  }

  if (user.emailOtpAttempts >= MAX_OTP_ATTEMPTS) {
    return res.status(429).json({
      success: false,
      message: "Too many attempts. Please resend a new OTP.",
    });
  }

  if (user.emailOtpExpiresAt.getTime() < Date.now()) {
    return res.status(400).json({
      success: false,
      message: "OTP expired. Please resend a new OTP.",
    });
  }

  const ok = await bcrypt.compare(String(otp).trim(), user.emailOtpHash);
  user.emailOtpAttempts += 1;

  if (!ok) {
    await user.save();
    return res.status(400).json({
      success: false,
      message: "Invalid OTP",
    });
  }

  user.isVerified = true;
  user.emailOtpHash = null;
  user.emailOtpExpiresAt = null;
  user.emailOtpAttempts = 0;
  user.emailLoginChallengeHash = null;
  user.emailLoginChallengeExpiresAt = null;
  await user.save();

  const session = await createAuthenticatedSession(user, req, res);

  return res.status(200).json({
    success: true,
    message: "Verification successful. You are now signed in.",
    data: session,
  });
});


export const resendOtp = asyncHandler(async (req, res) => {
  const { email, challengeToken } = req.body;

  if (
    typeof email !== "string" ||
    !email.trim() ||
    typeof challengeToken !== "string"
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid email and login verification session are required",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select(
    "+emailOtpExpiresAt +emailOtpAttempts +emailLoginChallengeHash +emailLoginChallengeExpiresAt"
  );

  if (!user) {
    return res.status(200).json({
      success: true,
      message: "If the email exists, a verification code has been sent.",
    });
  }

  if (!isValidEmailLoginChallenge(user, challengeToken)) {
    return res.status(400).json({
      success: false,
      message: "Login verification expired. Please sign in again.",
    });
  }

  if (
    user.emailOtpExpiresAt &&
    user.emailOtpExpiresAt.getTime() - Date.now() > 9 * 60 * 1000 &&
    user.emailOtpAttempts < MAX_OTP_ATTEMPTS
  ) {
    return res.status(429).json({
      success: false,
      message: "Please wait before requesting another OTP",
    });
  }

  if (user.emailLoginChallengeHash) {
    user.emailLoginChallengeExpiresAt = new Date(
      Date.now() + LOGIN_CHALLENGE_EXPIRES_MS
    );
  }

  await issueOtpEmail(user, "verify");

  return res.status(200).json({
    success: true,
    message: "OTP resent. Please check your email.",
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: "All fields are required",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select(
    "+password +emailOtpExpiresAt +emailOtpAttempts"
  );

  if (!user) {
    return res.status(401).json({
      success: false,
      message: "Invalid email or password",
    });
  }

  const isPasswordValid = await bcrypt.compare(password, user.password);
  if (!isPasswordValid) {
    return res.status(401).json({
      success: false,
      message: "Invalid email or password",
    });
  }

  const otpWasRecentlyIssued =
    user.emailOtpExpiresAt &&
    user.emailOtpExpiresAt.getTime() - Date.now() > 9 * 60 * 1000 &&
    user.emailOtpAttempts < MAX_OTP_ATTEMPTS;
  const challengeToken = createEmailLoginChallenge(user);
  await user.save();
  if (!otpWasRecentlyIssued) {
    await issueOtpEmail(user, "verify");
  }

  return res.status(403).json({
    success: false,
    message: "Enter the email code to finish signing in",
    code: "EMAIL_OTP_REQUIRED",
    challengeToken,
  });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({
      success: false,
      message: "Email is required",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  const generic = {
    success: true,
    message: "If that email exists, an OTP has been sent.",
  };

  if (!user) {
    return res.status(200).json(generic);
  }

  await issueOtpEmail(user, "reset");

  return res.status(200).json(generic);
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { email, otp, newPassword } = req.body;

  if (!email || !otp || !newPassword) {
    return res.status(400).json({
      success: false,
      message: "Email, OTP and new password are required",
    });
  }

  if (typeof newPassword !== "string" || newPassword.length < 8) {
    return res.status(400).json({
      success: false,
      message: "Password must be at least 8 characters",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select(
    "+password +resetOtpHash +resetOtpExpiresAt +resetOtpAttempts"
  );

  if (!user || !user.resetOtpHash || !user.resetOtpExpiresAt) {
    return res.status(400).json({
      success: false,
      message: "Invalid or expired reset request",
    });
  }

  if (user.resetOtpAttempts >= MAX_OTP_ATTEMPTS) {
    return res.status(429).json({
      success: false,
      message: "Too many attempts. Request a new OTP.",
    });
  }

  if (user.resetOtpExpiresAt.getTime() < Date.now()) {
    return res.status(400).json({
      success: false,
      message: "OTP expired. Request a new one.",
    });
  }

  const ok = await bcrypt.compare(String(otp).trim(), user.resetOtpHash);
  user.resetOtpAttempts += 1;

  if (!ok) {
    await user.save();
    return res.status(400).json({
      success: false,
      message: "Invalid OTP",
    });
  }

  user.password = await bcrypt.hash(newPassword, 10);
  user.resetOtpHash = null;
  user.resetOtpExpiresAt = null;
  user.resetOtpAttempts = 0;
  await user.save();

  await Session.updateMany(
    { user: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  return res.status(200).json({
    success: true,
    message: "Password reset successful. Please log in.",
  });
});

export const refreshToken = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Refresh token not found",
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.REFRESH_JWT);
    const sessionId = decoded.jti;

    if (!sessionId) {
      clearRefreshCookie(res);
      return res.status(401).json({
        success: false,
        message: "Invalid session",
      });
    }

    const session = await Session.findOne({
      sessionId,
      revokedAt: null,
    });

    if (!session) {
      clearRefreshCookie(res);
      return res.status(401).json({
        success: false,
        message: "Session not found",
      });
    }

    const isMatch = await bcrypt.compare(token, session.refreshTokenHash);

    if (!isMatch) {
      session.revokedAt = new Date();
      await session.save();
      clearRefreshCookie(res);
      return res.status(401).json({
        success: false,
        message: "Refresh token reuse detected",
      });
    }

    const user = await User.findById(session.user);
    if (!user) {
      session.revokedAt = new Date();
      await session.save();
      clearRefreshCookie(res);
      return res.status(401).json({
        success: false,
        message: "User not found",
      });
    }

    const newAccessToken = signAccessToken(user);
    const newSessionId = generateSessionId();
    const newRefreshToken = signRefreshToken(user, newSessionId);
    const newRefreshTokenHash = await bcrypt.hash(newRefreshToken, 10);

    session.sessionId = newSessionId;
    session.refreshTokenHash = newRefreshTokenHash;
    await session.save();

    setRefreshCookie(res, newRefreshToken);

    return res.status(200).json({
      success: true,
      message: "Token refreshed successfully",
      data: {
        accessToken: newAccessToken,
      },
    });
  } catch {
    clearRefreshCookie(res);
    return res.status(401).json({
      success: false,
      message: "Refresh token invalid or expired",
    });
  }
});

export const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;

  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.REFRESH_JWT);
      const sessionId = decoded.jti;

      if (sessionId) {
        await Session.updateOne(
          { sessionId, revokedAt: null },
          { $set: { revokedAt: new Date() } }
        );
      }
    } catch {}
  }

  clearRefreshCookie(res);

  return res.status(200).json({
    success: true,
    message: "Logout successful",
  });
});
