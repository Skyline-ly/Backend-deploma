import express from "express";

import {
  getPublicDeliveryCompanies,
  getAllDeliveryCompanies,
  createDeliveryCompany,
  updateDeliveryCompany,
  deleteDeliveryCompany,
  updateSellerDeliveries,
} from "../controller/deliveryController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";

const deliveryRoute = express.Router();

deliveryRoute.get("/public", getPublicDeliveryCompanies);
deliveryRoute.patch(
  "/me/deliveries",
  verifyToken,
  authorizeRoles("seller"),
  updateSellerDeliveries
);

deliveryRoute.get(
  "/",
  verifyToken,
  authorizeRoles("admin"),
  getAllDeliveryCompanies
);
deliveryRoute.post(
  "/create",
  verifyToken,
  authorizeRoles("admin"),
  createDeliveryCompany
);
deliveryRoute.put(
  "/:id",
  verifyToken,
  authorizeRoles("admin"),
  updateDeliveryCompany
);
deliveryRoute.delete(
  "/:id",
  verifyToken,
  authorizeRoles("admin"),
  deleteDeliveryCompany
);

export default deliveryRoute;
