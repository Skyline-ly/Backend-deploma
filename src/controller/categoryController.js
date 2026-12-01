import Category from "../model/category.js";
import ProductType from "../model/productType.js";
import { deleteFromCloudinary } from "../service/deleteFromCloudinary.js";
import asyncHandler from "express-async-handler";
import { buildDateRange, isAllowedSort } from "../util/query.js";

const createCategory = asyncHandler(async (req, res) => {
  const { name } = req.body;

  if (!name?.trim()) {
    return res.status(400).json({ message: "Name is required" });
  }

  if (!req.file) {
    return res.status(400).json({ message: "Image is required" });
  }

  const existingCategory = await Category.findOne({
    name: name.trim(),
    deletedAt: null,
  });

  if (existingCategory) {
    return res.status(400).json({ message: "Category already exists" });
  }

  const image = {
    url: req.file.path,
    publicId: req.file.filename,
  };

  const category = await Category.create({
    name: name.trim(),
    image,
    createdBy: req.user.id,
  });

  return res.status(201).json({
    success: true,
    message: "Category created successfully",
    data: category,
  });
});

const updateCategory = asyncHandler(async (req, res) => {
  const { name } = req.body;
  const { id } = req.params;

  const category = await Category.findOne({
    _id: id,
    isActive: true,
    deletedAt: null,
  });

  if (!category) {
    return res.status(404).json({ message: "Category not found" });
  }

  const oldImg = category.image?.publicId;

  if (name !== undefined) {
    const categoryName = name.trim();
    if (!categoryName) {
      return res.status(400).json({ message: "Category name cannot be empty" });
    }

    const existingCategory = await Category.findOne({
      name: categoryName,
      _id: { $ne: id },
      deletedAt: null,
    });

    if (existingCategory) {
      return res.status(400).json({ message: "Category name already exists" });
    }

    category.name = categoryName;
  }

  if (req.file) {
    category.image = {
      url: req.file.path,
      publicId: req.file.filename,
    };
  }

  await category.save();

  if (req.file && oldImg) {
    await deleteFromCloudinary(oldImg);
  }

  return res.status(200).json({
    success: true,
    message: "Category updated successfully",
    data: category,
  });
});


const softDelete = asyncHandler(async (req, res) => {
  const { id } = req.params;


  const productTypeCount = await ProductType.countDocuments({
    category: id,
    deletedAt: null,
  });

  if (productTypeCount > 0) {
    return res.status(400).json({
      success: false,
      message: `Cannot delete this category. It has ${productTypeCount} product type(s). Please reassign them to another category first (go to Product Type → Edit → change category).`,
    });
  }

  const category = await Category.findOneAndUpdate(
    {
      _id: id,
      isActive: true,
      deletedAt: null,
    },
    {
      $set: {
        isActive: false,
        deletedAt: new Date(),
      },
    },
    { new: true }
  );

  if (!category) {
    return res.status(404).json({
      success: false,
      message: "Category not found",
    });
  }

  return res.status(200).json({
    success: true,
    message: "Category moved to trash",
    data: category,
  });
});


const restoreCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const category = await Category.findOneAndUpdate(
    {
      _id: id,
      isActive: false,
      deletedAt: { $ne: null },
    },
    {
      $set: {
        isActive: true,
        deletedAt: null,
      },
    },
    { new: true }
  );

  if (!category) {
    return res.status(404).json({
      success: false,
      message: "Deleted category not found",
    });
  }

  return res.status(200).json({
    success: true,
    message: "Category restored successfully",
    data: category,
  });
});


const hardDelete = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const productTypeCount = await ProductType.countDocuments({
    category: id,
    deletedAt: null,
  });

  if (productTypeCount > 0) {
    return res.status(400).json({
      success: false,
      message: "Cannot permanently delete. This category still has product types.",
    });
  }

  const category = await Category.findOneAndDelete({
    _id: id,
    isActive: false,
    deletedAt: { $ne: null },
  });

  if (!category) {
    return res.status(404).json({
      success: false,
      message: "Category not found or not in trash",
    });
  }

  if (category.image?.publicId) {
    await deleteFromCloudinary(category.image.publicId);
  }

  return res.status(200).json({
    success: true,
    message: "Category permanently deleted",
    data: category,
  });
});

const getCategoryByIdAdmin = asyncHandler(async (req, res) => {
  const category = await Category.findOne({
    _id: req.params.id,
    deletedAt: null,
  }).populate("createdBy", "username email");

  if (!category) {
    return res.status(404).json({ success: false, message: "Category not found" });
  }

  return res.status(200).json({ success: true, data: category });
});

const getCategoryByIdUser = asyncHandler(async (req, res) => {
  const category = await Category.findOne({
    _id: req.params.id,
    isActive: true,
    deletedAt: null,
  });

  if (!category) {
    return res.status(404).json({ success: false, message: "Category not found" });
  }

  return res.status(200).json({ success: true, data: category });
});

const getAllCategories = asyncHandler(async (req, res) => {
  const { search = "", isActive, limit = 20, page = 1 } = req.query;
  const sort = req.query.sort || "-createdAt";

  if (!isAllowedSort(req.query.sort, ["name", "createdAt"])) {
    return res.status(400).json({
      success: false,
      message: "Sort must be name or createdAt.",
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
    filter.name = { $regex: search.trim(), $options: "i" };
  }

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) filter.createdAt = range;

  const pageNumber = Math.max(1, Number(page) || 1);
  const limitNumber = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (pageNumber - 1) * limitNumber;

  const [categories, total] = await Promise.all([
    Category.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limitNumber),
    Category.countDocuments(filter),
  ]);

  return res.status(200).json({
    success: true,
    message: "Categories retrieved successfully",
    data: categories,
    total,
    page: pageNumber,
    pages: Math.ceil(total / limitNumber),
  });
});

export {
  createCategory,
  updateCategory,
  getAllCategories,
  getCategoryByIdAdmin,
  getCategoryByIdUser,
  softDelete,
  hardDelete,
  restoreCategory,
};