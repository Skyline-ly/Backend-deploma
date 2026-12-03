import express from "express";
import {
  getSellerTemplate,
  upsertSellerTemplate,
  deleteSellerTemplate,
  sellerApply,
  getAllUser,
  approveSellerApplication,
  suspendSellerApplication,
  unsuspendSellerApplication,
  rejectSellerApplication,
  unrejectSellerApplication,
  getSellerApplicationById,
  getMyProfile,
  getPublicSellerProfile,
  getMySellerApplication,
  updateMySellerLocation,
  updateMyProfile,
  updateMyAvatar,
  changeMyPassword,
  addAddress,
  updateAddress,
  setDefaultAddress,
  deleteAddress,
} from "../controller/userController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";
import upload from "../middleware/upload.js";


const userRoute = express.Router();

userRoute.get("/public-sellers/:sellerId", getPublicSellerProfile);
userRoute.get("/seller-template", verifyToken, getSellerTemplate);
userRoute.post(
  "/seller-template",
  verifyToken,
  authorizeRoles("admin"),
  upload.single("report"),
  upsertSellerTemplate
);
userRoute.delete(
  "/seller-template",
  verifyToken,
  authorizeRoles("admin"),
  deleteSellerTemplate
);

userRoute.post(
  "/sellerApply",
  verifyToken,
  authorizeRoles("customer"),
  upload.single("report"),
  sellerApply
);

userRoute.get(
  "/me",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  getMyProfile
);
userRoute.get(
  "/me/seller-application",
  verifyToken,
  authorizeRoles("seller"),
  getMySellerApplication
);
userRoute.patch(
  "/me/seller-location",
  verifyToken,
  authorizeRoles("seller"),
  updateMySellerLocation
);
userRoute.patch(
  "/me",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  updateMyProfile
);
userRoute.patch(
  "/me/avatar",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  upload.single("avatar"),
  updateMyAvatar
);
userRoute.patch(
  "/me/password",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  changeMyPassword
);

userRoute.post(
  "/me/addresses",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  addAddress
);
userRoute.patch(
  "/me/addresses/:addressId",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  updateAddress
);
userRoute.patch(
  "/me/addresses/:addressId/default",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  setDefaultAddress
);
userRoute.delete(
  "/me/addresses/:addressId",
  verifyToken,
  authorizeRoles("admin", "seller", "customer"),
  deleteAddress
);


userRoute.get("/getAllUser", verifyToken, authorizeRoles("admin"), getAllUser);

userRoute.post(
  "/:id/approve",
  verifyToken,
  authorizeRoles("admin"),
  approveSellerApplication
);
userRoute.post(
  "/:id/reject",
  verifyToken,
  authorizeRoles("admin"),
  rejectSellerApplication
);
userRoute.patch(
  "/:id/unreject",
  verifyToken,
  authorizeRoles("admin"),
  unrejectSellerApplication
);
userRoute.patch(
  "/:id/suspend",
  verifyToken,
  authorizeRoles("admin"),
  suspendSellerApplication
);
userRoute.patch(
  "/:id/unsuspend",
  verifyToken,
  authorizeRoles("admin"),
  unsuspendSellerApplication
);


userRoute.get(
  "/:id",
  verifyToken,
  authorizeRoles("admin"),
  getSellerApplicationById
);

export default userRoute;
