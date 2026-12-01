import express from "express";

import {
  createCategory,
  updateCategory,
  getCategoryByIdAdmin,
  getCategoryByIdUser,
  softDelete,
  restoreCategory,
  hardDelete,
  getAllCategories,
} from "../controller/categoryController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";
import upload from "../middleware/upload.js";




const categoryRoute = express.Router();


categoryRoute.get("/getAllCategory",getAllCategories );

categoryRoute.get("/:id", getCategoryByIdUser);

categoryRoute.post("/create", verifyToken,authorizeRoles("admin") ,upload.single("image"), createCategory);

categoryRoute.put("/:id/update",verifyToken,authorizeRoles("admin"), upload.single("image"), updateCategory);

categoryRoute.get("/admin/:id",verifyToken,authorizeRoles('admin') ,getCategoryByIdAdmin);

categoryRoute.patch("/:id/soft-delete",verifyToken,authorizeRoles('admin'),  softDelete);

categoryRoute.patch("/:id/restore",verifyToken,authorizeRoles('admin'), restoreCategory);

 categoryRoute.post('/:id/delete',verifyToken,authorizeRoles("admin"),hardDelete)

export default categoryRoute;