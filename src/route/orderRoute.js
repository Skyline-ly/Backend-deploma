import express from "express";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";
import upload from "../middleware/upload.js";
import { adminCancelOrder ,
  createOrderFromCart,
  getMyOrders,
  cancelMyOrder,
  getSellerOrders,
  updateOrderStatus,
  getAdminOrders,} from "../controller/orderContoller.js";

const orderRoute = express.Router();

orderRoute.post(
  "/from-cart",
  verifyToken,
  authorizeRoles("customer"),
  createOrderFromCart
);
orderRoute.get(
  "/my-orders",
  verifyToken,
  authorizeRoles("customer"),
  getMyOrders
);
orderRoute.patch(
  "/:orderId/cancel",
  verifyToken,
  authorizeRoles("customer"),
  cancelMyOrder
);

orderRoute.get(
  "/seller-orders",
  verifyToken,
  authorizeRoles("seller"),
  getSellerOrders
);
orderRoute.patch(
  "/:orderId/status",
  verifyToken,
  authorizeRoles("seller"),
  upload.single("proofImage"),
  updateOrderStatus
);

orderRoute.get(
  "/admin-orders",
  verifyToken,
  authorizeRoles("admin"),
  getAdminOrders
);
orderRoute.patch(
  "/admin/:orderId/cancel",
  verifyToken,
  authorizeRoles("admin"),
  adminCancelOrder
);

export default orderRoute;
