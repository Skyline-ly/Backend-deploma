import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import DeliveryCompany from "../model/delivery.js";
import User from "../model/user.js";

export const getPublicDeliveryCompanies = asyncHandler(async (req, res) => {
  const list = await DeliveryCompany.find({
    isActive: true,
    deletedAt: null,
  }).sort("fee name");

  res.status(200).json({ success: true, data: list });
});

export const getAllDeliveryCompanies = asyncHandler(async (req, res) => {
  const list = await DeliveryCompany.find({ deletedAt: null }).sort("-createdAt");
  res.status(200).json({ success: true, data: list });
});

export const createDeliveryCompany = asyncHandler(async (req, res) => {
  const { name, fee, estimatedDays, isActive = true } = req.body;

  if (!name?.trim() || fee === undefined || Number(fee) < 0) {
    return res.status(400).json({
      success: false,
      message: "Company name and a valid fee (>= 0) are required",
    });
  }

  const exists = await DeliveryCompany.findOne({
    name: { $regex: `^${name.trim()}$`, $options: "i" },
    deletedAt: null,
  });
  if (exists) {
    return res.status(409).json({
      success: false,
      message: "A delivery company with this name already exists",
    });
  }

  const company = await DeliveryCompany.create({
    name: name.trim(),
    fee: Number(fee),
    estimatedDays: estimatedDays?.trim() || "1–2 days",
    isActive: Boolean(isActive),
  });

  res.status(201).json({
    success: true,
    message: "Delivery company created",
    data: company,
  });
});

export const updateDeliveryCompany = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: "Invalid ID" });
  }

  const company = await DeliveryCompany.findOne({ _id: id, deletedAt: null });
  if (!company) {
    return res.status(404).json({ success: false, message: "Not found" });
  }

  const { name, fee, estimatedDays, isActive } = req.body;
  if (name?.trim()) company.name = name.trim();
  if (fee !== undefined && Number(fee) >= 0) company.fee = Number(fee);
  if (estimatedDays !== undefined) company.estimatedDays = estimatedDays.trim();
  if (typeof isActive === "boolean") company.isActive = isActive;

  await company.save();

  res.status(200).json({
    success: true,
    message: "Delivery company updated",
    data: company,
  });
});

export const deleteDeliveryCompany = asyncHandler(async (req, res) => {
  const company = await DeliveryCompany.findOneAndUpdate(
    { _id: req.params.id, deletedAt: null },
    { deletedAt: new Date(), isActive: false },
    { new: true }
  );

  if (!company) {
    return res.status(404).json({ success: false, message: "Not found" });
  }

  res.status(200).json({ success: true, message: "Delivery company removed" });
});

export const updateSellerDeliveries = asyncHandler(async (req, res) => {
  const { deliveryIds = [] } = req.body;

  if (!Array.isArray(deliveryIds) || deliveryIds.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Please select at least one delivery company for your shop",
    });
  }

  const user = await User.findById(req.user.id);
  if (!user || user.role !== "seller") {
    return res.status(403).json({
      success: false,
      message: "Only sellers can configure shop delivery options",
    });
  }

  user.enabledDeliveries = deliveryIds;
  await user.save();

  res.status(200).json({
    success: true,
    message: "Shop delivery options updated successfully",
    data: user.enabledDeliveries,
  });
});
