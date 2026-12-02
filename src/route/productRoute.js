import express from "express";

import {
  approveProduct,
  approveRevision,
  createProduct,
  dismissRevision,
  generateVariants,
  getAllProducts,
  getAllSellerShops,
  getMyProducts,
  getPendingProducts,
  getProduct,
  getProductForReview,
  getPublicProduct,
  getSellerShopProducts,
  hardDeleteProduct,
  rejectProduct,
  rejectRevision,
  restoreProduct,
  saveVariants,
  setProductActive,
  softDeleteProduct,
  submitProduct,
  updateLiveStockPrice,
  updateProduct,
  updateVariations,
} from "../controller/productController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";
import upload from "../middleware/upload.js";


const productRoute = express.Router();

productRoute.get("/", getAllProducts);
productRoute.get("/public/:productId", getPublicProduct);


productRoute.post(
  "/create",
  verifyToken,
  authorizeRoles("seller"),
  createProduct
);

productRoute.get(
  "/my-products",
  verifyToken,
  authorizeRoles("seller"),
  getMyProducts
);

productRoute.get(
  "/pending",
  verifyToken,
  authorizeRoles("admin"),
  getPendingProducts
);

productRoute.get(
  "/shops",
  verifyToken,
  authorizeRoles("admin"),
  getAllSellerShops
);

productRoute.get(
  "/shops/:sellerId/products",
  verifyToken,
  authorizeRoles("admin"),
  getSellerShopProducts
);

productRoute.put(
  "/:id/approve",
  verifyToken,
  authorizeRoles("admin"),
  approveProduct
);

productRoute.put(
  "/:id/reject",
  verifyToken,
  authorizeRoles("admin"),
  rejectProduct
);

productRoute.get(
  "/:id/review",
  verifyToken,
  authorizeRoles("admin"),
  getProductForReview
);

productRoute.put(
  "/:id/revision/approve",
  verifyToken,
  authorizeRoles("admin"),
  approveRevision
);

productRoute.put(
  "/:id/revision/reject",
  verifyToken,
  authorizeRoles("admin"),
  rejectRevision
);

productRoute.put(
  "/:productId/variations",
  verifyToken,
  authorizeRoles("seller"),
  upload.any(),
  updateVariations
);

productRoute.post(
  "/:productId/generate-variants",
  verifyToken,
  authorizeRoles("seller"),
  generateVariants
);

productRoute.put(
  "/:productId/save-variants",
  verifyToken,
  authorizeRoles("seller"),
  saveVariants
);

productRoute.patch(
  "/:productId/stock-price",
  verifyToken,
  authorizeRoles("seller"),
  updateLiveStockPrice
);

productRoute.patch(
  "/:productId/active",
  verifyToken,
  authorizeRoles("seller"),
  setProductActive
);

productRoute.patch(
  "/:productId/dismiss-revision",
  verifyToken,
  authorizeRoles("seller"),
  dismissRevision
);

productRoute.patch(
  "/:productId/submit",
  verifyToken,
  authorizeRoles("seller"),
  submitProduct
);

productRoute.patch(
  "/:productId/restore",
  verifyToken,
  authorizeRoles("seller"),
  restoreProduct
);

productRoute.delete(
  "/:productId/hard",
  verifyToken,
  authorizeRoles("seller"),
  hardDeleteProduct
);

productRoute.get(
  "/:productId",
  verifyToken,
  authorizeRoles("seller"),
  getProduct
);

productRoute.put(
  "/:productId",
  verifyToken,
  authorizeRoles("seller"),
  updateProduct
);

productRoute.delete(
  "/:productId",
  verifyToken,
  authorizeRoles("seller"),
  softDeleteProduct
);

export default productRoute;
