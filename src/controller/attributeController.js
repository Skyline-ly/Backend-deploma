import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Attributes from "../model/attribute.js";
import ProductType from "../model/productType.js";
import { createSlug } from "../util/variantHelper.js";
import { buildDateRange, isAllowedSort } from "../util/query.js";

const sanitizeOptions = (options) => {
  if (!Array.isArray(options)) return [];
  return [...new Set(options.map((o) => String(o).trim()).filter(Boolean))];
};

export const createAttribute = asyncHandler(async (req, res) => {
  const { name, code, inputType = "select", options = [] } = req.body;

  if (!name?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Attribute name is required",
    });
  }

  const finalCode = code ? createSlug(code) : createSlug(name);

  const existing = await Attributes.findOne({
    code: finalCode,
    deletedAt: null,
  });

  if (existing) {
    return res.status(409).json({
      success: false,
      message: "Attribute with this code already exists",
    });
  }

  const allowedTypes = ["text", "select", "color", "number"];
  if (!allowedTypes.includes(inputType)) {
    return res.status(400).json({
      success: false,
      message: `inputType must be one of: ${allowedTypes.join(", ")}`,
    });
  }

  const attribute = await Attributes.create({
    name: name.trim(),
    code: finalCode,
    inputType,
    options: inputType === "select" ? sanitizeOptions(options) : [],
  });

  res.status(201).json({
    success: true,
    message: "Attribute created successfully",
    data: attribute,
  });
});

export const getAttributes = asyncHandler(async (req, res) => {
  const { isActive, search = "", inputType } = req.query;
  const sort = req.query.sort || "-createdAt";
  const allowedTypes = ["text", "select", "color", "number"];

  if (!isAllowedSort(req.query.sort, ["name", "code", "createdAt"])) {
    return res.status(400).json({
      success: false,
      message: "Sort must be name, code, or createdAt.",
    });
  }
  if (inputType !== undefined && !allowedTypes.includes(inputType)) {
    return res.status(400).json({
      success: false,
      message: `inputType must be one of: ${allowedTypes.join(", ")}`,
    });
  }

  const filter = {};

  if (isActive === "true") {
    filter.isActive = true;
    filter.deletedAt = null;
  } else if (isActive === "false") {
    filter.isActive = false;
    filter.deletedAt = { $ne: null };
  } else {
    filter.isActive = true;
    filter.deletedAt = null;
  }

  if (search.trim()) {
    filter.$or = [
      { name: { $regex: search.trim(), $options: "i" } },
      { code: { $regex: search.trim(), $options: "i" } },
    ];
  }

  if (inputType) filter.inputType = inputType;

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) filter.createdAt = range;

  const attributes = await Attributes.find(filter).sort(sort);

  res.status(200).json({
    success: true,
    message: "Attributes fetched successfully",
    data: attributes,
  });
});

export const getAttributeById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: "Invalid attribute ID" });
  }

  const attribute = await Attributes.findOne({ _id: id, deletedAt: null });

  if (!attribute) {
    return res.status(404).json({ success: false, message: "Attribute not found" });
  }

  res.status(200).json({
    success: true,
    message: "Attribute fetched successfully",
    data: attribute,
  });
});

export const updateAttribute = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, code, inputType, options, isActive } = req.body;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: "Invalid attribute ID" });
  }

  const attribute = await Attributes.findOne({ _id: id, deletedAt: null });
  if (!attribute) {
    return res.status(404).json({ success: false, message: "Attribute not found" });
  }

  if (name !== undefined) {
    if (!name.trim()) {
      return res.status(400).json({ success: false, message: "Name cannot be empty" });
    }
    attribute.name = name.trim();
  }

  if (code !== undefined) {
    const finalCode = createSlug(code);
    const existing = await Attributes.findOne({
      code: finalCode,
      _id: { $ne: id },
      deletedAt: null,
    });
    if (existing) {
      return res.status(409).json({ success: false, message: "Attribute code already exists" });
    }
    attribute.code = finalCode;
  }

  if (inputType !== undefined) {
    const allowedTypes = ["text", "select", "color", "number"];
    if (!allowedTypes.includes(inputType)) {
      return res.status(400).json({
        success: false,
        message: `inputType must be one of: ${allowedTypes.join(", ")}`,
      });
    }
    attribute.inputType = inputType;
    if (inputType !== "select") {
      attribute.options = [];
    }
  }

  if (options !== undefined && attribute.inputType === "select") {
    attribute.options = sanitizeOptions(options);
  }

  if (isActive !== undefined) attribute.isActive = isActive;

  await attribute.save();

  res.status(200).json({
    success: true,
    message: "Attribute updated successfully",
    data: attribute,
  });
});

export const softDeleteAttribute = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: "Invalid attribute ID" });
  }

  const usedCount = await ProductType.countDocuments({
    "attributes.attribute": id,
    deletedAt: null,
  });

  if (usedCount > 0) {
    return res.status(400).json({
      success: false,
      message: `Cannot move to trash. This attribute is still used in ${usedCount} product type(s). Please remove it from product types first.`,
    });
  }

  const attribute = await Attributes.findOneAndUpdate(
    { _id: id, deletedAt: null },
    { isActive: false, deletedAt: new Date() },
    { returnDocument: "after" }
  );

  if (!attribute) {
    return res.status(404).json({
      success: false,
      message: "Attribute not found or already in trash",
    });
  }

  res.status(200).json({
    success: true,
    message: "Attribute moved to trash",
    data: attribute,
  });
});

export const restoreAttribute = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({ success: false, message: "Invalid attribute ID" });
  }

  const trashedAttr = await Attributes.findOne({
    _id: id,
    deletedAt: { $ne: null },
  });
  if (!trashedAttr) {
    return res.status(404).json({
      success: false,
      message: "Deleted attribute not found",
    });
  }

  const codeConflict = await Attributes.findOne({
    code: trashedAttr.code,
    deletedAt: null,
  });
  if (codeConflict) {
    return res.status(409).json({
      success: false,
      message: `Cannot restore: active attribute "${codeConflict.name}" already uses code "${trashedAttr.code}".`,
    });
  }

  trashedAttr.isActive = true;
  trashedAttr.deletedAt = null;
  await trashedAttr.save();

  res.status(200).json({
    success: true,
    message: "Attribute restored successfully",
    data: trashedAttr,
  });
});
