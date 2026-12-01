import express from "express";

import {
  generateKhqrPayment,
  checkKhqrPayment,
  getAllPaymentsAdmin,
  markCustomerRefunded,
  markSellerPaid,
} from "../controller/paymentController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";

const paymentRoute = express.Router();

paymentRoute.post("/khqr/:orderId", verifyToken, authorizeRoles("customer"), generateKhqrPayment);
paymentRoute.get("/khqr/:orderId/check", verifyToken, authorizeRoles("customer"), checkKhqrPayment);

paymentRoute.get("/admin-payments", verifyToken, authorizeRoles("admin"), getAllPaymentsAdmin);
paymentRoute.patch("/admin/:orderId/refund", verifyToken, authorizeRoles("admin"), markCustomerRefunded);
paymentRoute.patch("/admin/:orderId/payout", verifyToken, authorizeRoles("admin"), markSellerPaid);

export default paymentRoute;
