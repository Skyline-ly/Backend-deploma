import express from "express";

import {
  getMyCart,
  addToCart,
  updateCartItem,
  removeFromCart,
  clearCart,
} from "../controller/cartController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";



const cartRoute = express.Router();


cartRoute.get("/",verifyToken,authorizeRoles("customer"), getMyCart);
cartRoute.post("/add",verifyToken,authorizeRoles("customer"),addToCart);
cartRoute.patch("/item/:itemId", verifyToken,authorizeRoles("customer"),updateCartItem);
cartRoute.delete("/item/:itemId", verifyToken, authorizeRoles("customer"),removeFromCart);
cartRoute.delete("/clear", verifyToken,authorizeRoles("customer"), clearCart);

export default cartRoute;