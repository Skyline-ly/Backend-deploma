import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Conversation from "../model/conversation.js";
import Message from "../model/message.js";
import User from "../model/user.js";

export const startOrGetConversation = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { sellerId, productId } = req.body;

  if (!mongoose.isValidObjectId(sellerId)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid seller ID" });
  }

  if (String(userId) === String(sellerId)) {
    return res
      .status(400)
      .json({ success: false, message: "You cannot chat with yourself" });
  }

  const seller = await User.findOne({ _id: sellerId, role: "seller" }).select(
    "username email"
  );
  if (!seller) {
    return res
      .status(404)
      .json({ success: false, message: "Seller not found" });
  }

  let convo = await Conversation.findOne({
    customer: userId,
    seller: sellerId,
  });

  if (!convo) {
    convo = await Conversation.create({
      customer: userId,
      seller: sellerId,
      product: mongoose.isValidObjectId(productId) ? productId : null,
    });
  } else if (mongoose.isValidObjectId(productId)) {
    convo.product = productId;
    await convo.save();
  }

  const populated = await Conversation.findById(convo._id)
    .populate("customer", "username email")
    .populate("seller", "username email")
    .populate("product", "name minPrice");

  res.status(200).json({ success: true, data: populated });
});

export const getMyConversations = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const filter =
    req.user.role === "seller" ? { seller: userId } : { customer: userId };

  const convos = await Conversation.find(filter)
    .populate("customer", "username email")
    .populate("seller", "username email")
    .populate("product", "name minPrice")
    .sort("-lastMessageAt");

  res.status(200).json({ success: true, data: convos });
});

export const getMessages = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid conversation ID" });
  }

  const convo = await Conversation.findById(id);
  if (!convo) {
    return res
      .status(404)
      .json({ success: false, message: "Conversation not found" });
  }

  const isCustomer = String(convo.customer) === String(userId);
  const isSeller = String(convo.seller) === String(userId);
  if (!isCustomer && !isSeller) {
    return res.status(403).json({ success: false, message: "Access denied" });
  }

  if (isCustomer && convo.customerUnread > 0) {
    convo.customerUnread = 0;
    await convo.save();
  } else if (isSeller && convo.sellerUnread > 0) {
    convo.sellerUnread = 0;
    await convo.save();
  }

  await Message.updateMany(
    { conversation: id, sender: { $ne: userId }, isRead: false },
    { $set: { isRead: true } }
  );

  const messages = await Message.find({ conversation: id })
    .populate("sender", "username role")
    .populate("productRef", "name minPrice")
    .sort("createdAt");

  res.status(200).json({ success: true, data: messages });
});

export const sendMessage = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;
  const { text, productRef } = req.body;

  if (!text?.trim()) {
    return res
      .status(400)
      .json({ success: false, message: "Message text is required" });
  }

  const convo = await Conversation.findById(id);
  if (!convo) {
    return res
      .status(404)
      .json({ success: false, message: "Conversation not found" });
  }

  const isCustomer = String(convo.customer) === String(userId);
  const isSeller = String(convo.seller) === String(userId);
  if (!isCustomer && !isSeller) {
    return res.status(403).json({ success: false, message: "Access denied" });
  }

  const msg = await Message.create({
    conversation: id,
    sender: userId,
    text: text.trim(),
    productRef: mongoose.isValidObjectId(productRef) ? productRef : null,
  });

  convo.lastMessage = text.trim();
  convo.lastMessageAt = new Date();
  if (isCustomer) {
    convo.sellerUnread += 1;
  } else {
    convo.customerUnread += 1;
  }
  await convo.save();

  const populatedMsg = await Message.findById(msg._id)
    .populate("sender", "username role")
    .populate("productRef", "name minPrice");

  const io = req.app.get("io");
  if (io) {
    io.to(`conversation_${id}`).emit("new_message", populatedMsg);
  }

  res.status(201).json({ success: true, data: populatedMsg });
});
