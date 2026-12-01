import express from "express";


import { verifyToken } from "../middleware/verifyToken.js";
import authorizeRoles from "../middleware/roleVerify.js";
import {  
  startOrGetConversation,
  getMyConversations,
  getMessages,
  sendMessage, } from "../controller/chatController.js";


const chatRoute = express.Router();

chatRoute.post(
  "/start",
  verifyToken,
  authorizeRoles("customer"),
  startOrGetConversation
);

chatRoute.get(
  "/conversations",
  verifyToken,
  authorizeRoles("customer", "seller"),
  getMyConversations
);

chatRoute.get(
  "/conversations/:id/messages",
  verifyToken,
  authorizeRoles("customer", "seller"),
  getMessages
);

chatRoute.post(
  "/conversations/:id/messages",
  verifyToken,
  authorizeRoles("customer", "seller"),
  sendMessage
);

export default chatRoute;
