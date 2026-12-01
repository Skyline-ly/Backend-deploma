
import express from "express";

import {
  createProductType,
  getProductTypeById,
  getProductTypes,
  restoreProductType,
  softDeleteProductType,
  updateProductType,
  getPublicProductTypes,
  getPublicProductTypeFilters,
} from "../controller/productTypeController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";
import upload from "../middleware/upload.js";


const productTypeRoute = express.Router();

productTypeRoute.get(
  "/public",
  getPublicProductTypes
);
productTypeRoute.get(
  "/public/:id/filters",
  getPublicProductTypeFilters
);
productTypeRoute.post(
  "/create",
  verifyToken,
  authorizeRoles("admin"),
  upload.single("image"),
  createProductType
);


productTypeRoute.get(
  "/",
  verifyToken,
  authorizeRoles("admin","seller"),
  getProductTypes
);


productTypeRoute.get(
  "/:id",
  verifyToken,
  authorizeRoles("admin","seller"),
  getProductTypeById
);


productTypeRoute.put(
  "/update/:id",
  verifyToken,
  authorizeRoles("admin"),
  upload.single("image"),
  updateProductType
);




productTypeRoute.delete(
  "/delete/:id",
  verifyToken,
  authorizeRoles("admin"),
  softDeleteProductType
);


productTypeRoute.patch(
  "/restore/:id",
  verifyToken,
  authorizeRoles("admin"),
  restoreProductType
);

export default productTypeRoute;
