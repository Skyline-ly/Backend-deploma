import express from "express";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";
import {
  getMyWishlist,
  addToWishlist,
  removeFromWishlist,
  toggleWishlist,
} from "../controller/wishlistController.js";

const wishlistRoute = express.Router();

wishlistRoute.get("/", verifyToken, authorizeRoles("customer"), getMyWishlist);
wishlistRoute.post("/add", verifyToken, authorizeRoles("customer"), addToWishlist);
wishlistRoute.post("/toggle", verifyToken, authorizeRoles("customer"), toggleWishlist);
wishlistRoute.delete("/item/:productId", verifyToken, authorizeRoles("customer"), removeFromWishlist);

export default wishlistRoute;
