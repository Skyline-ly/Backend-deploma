import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Brand from "../model/brand.js";


export const getPublicBrands = asyncHandler(async (req, res) => {
  const filter = { isActive: true, deletedAt: null };
  if (req.query.productType && mongoose.isValidObjectId(req.query.productType)) {
    filter.$or = [
      { productType: req.query.productType },
      { productType: null },
    ];
  }

  const brands = await Brand.find(filter)
    .populate("productType", "name")
    .sort("name");

  res.status(200).json({ success: true, data: brands });
});


export const getAllBrandsAdmin = asyncHandler(async (req, res) => {
  const filter =
    req.query.showTrash === "true"
      ? { deletedAt: { $ne: null } }
      : { deletedAt: null };
  const brands = await Brand.find(filter)
    .populate("productType", "name")
    .sort("-createdAt");

  res.status(200).json({ success: true, data: brands });
});


export const createBrand = asyncHandler(async (req, res) => {
  const { name, productType, specFields } = req.body;

  if (!name?.trim()) {
    return res
      .status(400)
      .json({ success: false, message: "Brand name is required" });
  }

  const exists = await Brand.findOne({
    name: { $regex: `^${name.trim()}$`, $options: "i" },
  });
  if (exists) {
    return res
      .status(409)
      .json({ success: false, message: "Brand already exists" });
  }

  const cleanedSpecs = Array.isArray(specFields)
    ? specFields.map((s) => String(s).trim()).filter(Boolean)
    : [];

  const brand = await Brand.create({
    name: name.trim(),
    productType: mongoose.isValidObjectId(productType) ? productType : null,
    specFields: cleanedSpecs,
  });

  res.status(201).json({
    success: true,
    message: "Brand created successfully",
    data: brand,
  });
});


export const updateBrand = asyncHandler(async (req, res) => {
  const { name, productType, specFields, isActive } = req.body;
  const brand = await Brand.findOne({
    _id: req.params.id,
    deletedAt: null,
  });

  if (!brand) {
    return res.status(404).json({ success: false, message: "Brand not found" });
  }

  if (name?.trim()) brand.name = name.trim();
  if (productType !== undefined) {
    brand.productType = mongoose.isValidObjectId(productType)
      ? productType
      : null;
  }
  if (Array.isArray(specFields)) {
    brand.specFields = specFields.map((s) => String(s).trim()).filter(Boolean);
  }
  if (typeof isActive === "boolean") brand.isActive = isActive;

  await brand.save();
  res
    .status(200)
    .json({ success: true, message: "Brand updated", data: brand });
});


export const deleteBrand = asyncHandler(async (req, res) => {
  const brand = await Brand.findOneAndUpdate(
    { _id: req.params.id, deletedAt: null },
    { $set: { isActive: false, deletedAt: new Date() } },
    { returnDocument: "after" }
  );
  if (!brand) {
    return res.status(404).json({ success: false, message: "Brand not found" });
  }
  res.status(200).json({
    success: true,
    message: "Brand moved to trash",
    data: brand,
  });
});

export const restoreBrand = asyncHandler(async (req, res) => {
  const brand = await Brand.findOneAndUpdate(
    { _id: req.params.id, deletedAt: { $ne: null } },
    { $set: { isActive: true, deletedAt: null } },
    { returnDocument: "after" }
  );
  if (!brand) {
    return res.status(404).json({
      success: false,
      message: "Trashed brand not found",
    });
  }
  res.status(200).json({
    success: true,
    message: "Brand restored successfully",
    data: brand,
  });
});
