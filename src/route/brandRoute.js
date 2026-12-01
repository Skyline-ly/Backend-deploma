import express from "express";

import {
  getPublicBrands,
  getAllBrandsAdmin,
  createBrand,
  updateBrand,
  deleteBrand,
} from "../controller/BrandController.js"
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";


const brandRoute = express.Router();

brandRoute.get("/public", getPublicBrands);
brandRoute.get("/", verifyToken, authorizeRoles("admin"), getAllBrandsAdmin);
brandRoute.post("/", verifyToken, authorizeRoles("admin"), createBrand);
brandRoute.put("/:id", verifyToken, authorizeRoles("admin"), updateBrand);
brandRoute.delete("/:id", verifyToken, authorizeRoles("admin"), deleteBrand);

export default brandRoute;
