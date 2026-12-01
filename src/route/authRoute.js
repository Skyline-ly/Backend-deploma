import express from "express";
import {
  register,
  verifyEmail,
  resendOtp,
  login,
  forgotPassword,
  resetPassword,
  refreshToken,
  logout,
} from "../controller/authController.js";

const authRoute = express.Router();

authRoute.post("/register", register);
authRoute.post("/verify-email", verifyEmail);
authRoute.post("/resend-otp", resendOtp);
authRoute.post("/login", login);
authRoute.post("/forgot-password", forgotPassword);
authRoute.post("/reset-password", resetPassword);
authRoute.post("/refresh-token", refreshToken);
authRoute.post("/logout", logout);

export default authRoute;
