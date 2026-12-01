
import express from "express";

import { createAttribute, getAttributeById, getAttributes, restoreAttribute, softDeleteAttribute, updateAttribute } from "../controller/attributeController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";




const attributeRoute = express.Router();
attributeRoute.post(
  "/create",
  verifyToken,
  authorizeRoles("admin"),
  createAttribute
);

attributeRoute.get(
  "/",
  verifyToken,
  authorizeRoles("admin"),
  getAttributes
);

attributeRoute.get(
  "/:id",
  verifyToken,
  authorizeRoles("admin"),
  getAttributeById
);

attributeRoute.put(
  "/update/:id",
  verifyToken,
  authorizeRoles("admin"),
  updateAttribute
);

attributeRoute.delete(
  "/delete/:id",
  verifyToken,
  authorizeRoles("admin"),
  softDeleteAttribute
);

attributeRoute.patch(
  "/restore/:id",
  verifyToken,
  authorizeRoles("admin"),
  restoreAttribute
);
export default attributeRoute;
