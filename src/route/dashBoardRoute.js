import express from "express";

import { adminDashboard,sellerDashboard } from "../controller/dashBoardController.js";
import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";

const dashboardRoute = express.Router();

dashboardRoute.get(
  "/admin",
  verifyToken,
  authorizeRoles("admin"),
  adminDashboard
);
dashboardRoute.get(
  "/seller",
  verifyToken,
  authorizeRoles("seller"),
  sellerDashboard
);

export default dashboardRoute;
