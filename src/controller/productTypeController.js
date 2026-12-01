import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Attributes from "../model/attribute.js";
import ProductType from "../model/productType.js";
import Product from "../model/product.js";
import Category from "../model/category.js";
import { deleteFromCloudinary } from "../service/deleteFromCloudinary.js";
import { createSlug } from "../util/variantHelper.js";
import buildQuery, { buildDateRange, isAllowedSort } from "../util/query.js";

const parseAttributes = (attributes) => {
  if (!attributes) return [];

  if (typeof attributes === "string") {
    try {
      attributes = JSON.parse(attributes);
    } catch {
      throw new Error("Invalid attributes JSON format");
    }
  }

  if (!Array.isArray(attributes)) {
    throw new Error("Attributes must be an array");
  }

  return attributes;
};

const validateAttributes = async (attributes) => {
  if (!Array.isArray(attributes) || attributes.length === 0) {
    throw new Error("At least one attribute is required");
  }

  const normalized = attributes.map((item, index) => {
    if (typeof item === "string") {
      return {
        attribute: item,
        isRequired: false,
        isVariant: false,
        sortOrder: index,
      };
    }

    return {
      attribute: item.attribute?.toString(),
      isRequired: Boolean(item.isRequired),
      isVariant: Boolean(item.isVariant),
      sortOrder: Number(item.sortOrder ?? index),
    };
  });

  const ids = normalized.map((item) => item.attribute);

  if (ids.some((id) => !id || !mongoose.isValidObjectId(id))) {
    throw new Error("Invalid attribute ID");
  }

  if (new Set(ids).size !== ids.length) {
    throw new Error("Duplicate attributes are not allowed");
  }

  const found = await Attributes.find({
    _id: { $in: ids },
    isActive: true,
    deletedAt: null,
  });

  if (found.length !== ids.length) {
    throw new Error("One or more attributes do not exist or are inactive");
  }

  return normalized;
};

export const createProductType = asyncHandler(async (req, res) => {
  const { name, category } = req.body;

  if (!name?.trim() || !category) {
    if (req.file?.filename) {
      await deleteFromCloudinary(req.file.filename);
    }

    return res.status(400).json({
      success: false,
      message: "Name and category are required",
    });
  }

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Image is required",
    });
  }

  if (!mongoose.isValidObjectId(category)) {
    await deleteFromCloudinary(req.file.filename);

    return res.status(400).json({
      success: false,
      message: "Invalid category ID",
    });
  }

  const categoryExists = await Category.findOne({
    _id: category,
    deletedAt: null,
    isActive: true,
  });

  if (!categoryExists) {
    await deleteFromCloudinary(req.file.filename);

    return res.status(404).json({
      success: false,
      message: "Category not found",
    });
  }

  let validatedAttributes;

  try {
    const parsed = parseAttributes(req.body.attributes);
    validatedAttributes = await validateAttributes(parsed);
  } catch (error) {
    await deleteFromCloudinary(req.file.filename);

    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }

  const slug = createSlug(name);

  const existing = await ProductType.findOne({
    category,
    slug,
    deletedAt: null,
  });

  if (existing) {
    await deleteFromCloudinary(req.file.filename);

    return res.status(409).json({
      success: false,
      message: "Product type already exists in this category",
    });
  }

  const image = {
    url: req.file.path,
    publicId: req.file.filename,
  };

  const productType = await ProductType.create({
    name: name.trim(),
    slug,
    category,
    image,
    attributes: validatedAttributes,
  });

  const result = await ProductType.findById(productType._id)
    .populate("category", "name")
    .populate("attributes.attribute", "name code inputType");

  res.status(201).json({
    success: true,
    message: "Product type created successfully",
    data: result,
  });
});

export const updateProductType = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { name, category, attributes, isActive } = req.body;

  if (!mongoose.isValidObjectId(id)) {
    if (req.file?.filename) {
      await deleteFromCloudinary(req.file.filename);
    }

    return res.status(400).json({
      success: false,
      message: "Invalid product type ID",
    });
  }

  const productType = await ProductType.findOne({
    _id: id,
    deletedAt: null,
  });

  if (!productType) {
    if (req.file?.filename) {
      await deleteFromCloudinary(req.file.filename);
    }

    return res.status(404).json({
      success: false,
      message: "Product type not found",
    });
  }

  if (category !== undefined) {
    if (!mongoose.isValidObjectId(category)) {
      if (req.file?.filename) {
        await deleteFromCloudinary(req.file.filename);
      }

      return res.status(400).json({
        success: false,
        message: "Invalid category ID",
      });
    }

    const categoryExists = await Category.findOne({
      _id: category,
      deletedAt: null,
      isActive: true,
    });

    if (!categoryExists) {
      if (req.file?.filename) {
        await deleteFromCloudinary(req.file.filename);
      }

      return res.status(404).json({
        success: false,
        message: "Category not found",
      });
    }
  }

  if (attributes !== undefined) {
    try {
      const parsed = parseAttributes(attributes);
      productType.attributes = await validateAttributes(parsed);
    } catch (error) {
      if (req.file?.filename) {
        await deleteFromCloudinary(req.file.filename);
      }

      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }
  }

  if (name !== undefined || category !== undefined) {
    const finalName =
      name !== undefined ? name.trim() : productType.name;

    if (!finalName) {
      if (req.file?.filename) {
        await deleteFromCloudinary(req.file.filename);
      }

      return res.status(400).json({
        success: false,
        message: "Name cannot be empty",
      });
    }

    const newSlug = createSlug(finalName);
    const targetCategory = category || productType.category;

    const duplicate = await ProductType.findOne({
      _id: { $ne: id },
      category: targetCategory,
      slug: newSlug,
      deletedAt: null,
    });

    if (duplicate) {
      if (req.file?.filename) {
        await deleteFromCloudinary(req.file.filename);
      }

      return res.status(409).json({
        success: false,
        message: "Product type already exists in this category",
      });
    }

    productType.name = finalName;
    productType.slug = newSlug;
  }

  if (category !== undefined) {
    productType.category = category;
  }

  if (isActive !== undefined) {
    productType.isActive = isActive === true || isActive === "true";
  }

  const oldImg = productType.image?.publicId;

  if (req.file) {
    productType.image = {
      url: req.file.path,
      publicId: req.file.filename,
    };
  }

  await productType.save();

  if (req.file && oldImg) {
    await deleteFromCloudinary(oldImg);
  }

  const result = await ProductType.findById(productType._id)
    .populate("category", "name")
    .populate("attributes.attribute", "name code inputType");

  res.status(200).json({
    success: true,
    message: "Product type updated successfully",
    data: result,
  });
});

export const getProductTypes = asyncHandler(async (req, res) => {
  if (!isAllowedSort(req.query.sort, ["name", "createdAt"])) {
    return res.status(400).json({
      success: false,
      message: "Sort must be name or createdAt.",
    });
  }

  const { query, sort, skip, limit, page } = buildQuery(req.query, {
    searchFields: ["name"],
    filterFields: ["category", "isActive"],
    defaultSort: "-createdAt",
  });

  if (req.query.trash === "true") {
    query.deletedAt = { $ne: null };
  } else {
    query.deletedAt = null;
  }

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) query.createdAt = range;

  const [productTypes, total] = await Promise.all([
    ProductType.find(query)
      .populate("category", "name")
      .populate("attributes.attribute", "name code inputType")
      .sort(sort)
      .skip(skip)
      .limit(limit),

    ProductType.countDocuments(query),
  ]);

  res.status(200).json({
    success: true,
    message: "Product types fetched successfully",
    data: productTypes,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

export const getProductTypeById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product type ID",
    });
  }

  const productType = await ProductType.findOne({
    _id: id,
    deletedAt: null,
  })
    .populate("category", "name")
    .populate("attributes.attribute", "name code inputType");

  if (!productType) {
    return res.status(404).json({
      success: false,
      message: "Product type not found",
    });
  }

  res.status(200).json({
    success: true,
    message: "Product type fetched successfully",
    data: productType,
  });
});

export const softDeleteProductType = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product type ID",
    });
  }

  const productCount = await Product.countDocuments({
    productType: id,
    deletedAt: null,
  });

  if (productCount > 0) {
    return res.status(400).json({
      success: false,
      message: `Cannot move to trash. This product type still has ${productCount} product(s). Please delete or reassign the products first.`,
    });
  }

  const productType = await ProductType.findOneAndUpdate(
    {
      _id: id,
      deletedAt: null,
    },
    {
      isActive: false,
      deletedAt: new Date(),
    },
    {
      new: true,
    }
  );

  if (!productType) {
    return res.status(404).json({
      success: false,
      message: "Product type not found or already in trash",
    });
  }

  res.status(200).json({
    success: true,
    message: "Product type moved to trash",
    data: productType,
  });
});

export const restoreProductType = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product type ID",
    });
  }

  const productType = await ProductType.findOne({
    _id: id,
    deletedAt: { $ne: null },
  });

  if (!productType) {
    return res.status(404).json({
      success: false,
      message: "Deleted product type not found",
    });
  }

  const duplicate = await ProductType.findOne({
    _id: { $ne: id },
    category: productType.category,
    slug: productType.slug,
    deletedAt: null,
  });

  if (duplicate) {
    return res.status(409).json({
      success: false,
      message: "Cannot restore. Another product type with this name already exists in this category.",
    });
  }

  productType.isActive = true;
  productType.deletedAt = null;

  await productType.save();

  res.status(200).json({
    success: true,
    message: "Product type restored successfully",
    data: productType,
  });
});

export const getPublicProductTypes = asyncHandler(async (req, res) => {
  const productTypes = await ProductType.find({
    isActive: true,
    deletedAt: null,
  })
    .select("_id name slug category image")
    .populate("category", "name")
    .sort({ name: 1 })
    .lean();

  res.status(200).json({
    success: true,
    data: productTypes,
  });
});

export const getPublicProductTypeFilters = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.isValidObjectId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product type ID",
    });
  }

  const productType = await ProductType.findOne({
    _id: id,
    isActive: true,
    deletedAt: null,
  })
    .populate(
      "attributes.attribute",
      "name code inputType isActive deletedAt"
    )
    .lean();

  if (!productType) {
    return res.status(404).json({
      success: false,
      message: "Product type not found",
    });
  }

  const filterableAttributes = (productType.attributes || []).filter(
    (item) =>
      item.isVariant &&
      item.attribute &&
      item.attribute.isActive &&
      !item.attribute.deletedAt
  );
  const attributeIds = filterableAttributes.map((item) => item.attribute._id);

  const availableValues = attributeIds.length
    ? await Product.aggregate([
        {
          $match: {
            productType: productType._id,
            status: { $in: ["approved", "published"] },
            isActive: true,
            deletedAt: null,
          },
        },
        { $unwind: "$options" },
        { $match: { "options.attribute": { $in: attributeIds } } },
        { $unwind: "$options.values" },
        {
          $group: {
            _id: "$options.attribute",
            values: { $addToSet: "$options.values.value" },
          },
        },
      ])
    : [];
  const valuesByAttribute = new Map(
    availableValues.map((entry) => [
      entry._id.toString(),
      entry.values
        .filter((value) => typeof value === "string" && value.trim())
        .sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
        ),
    ])
  );

  res.status(200).json({
    success: true,
    data: {
      _id: productType._id,
      name: productType.name,
      attributes: filterableAttributes.map((item) => ({
        attribute: item.attribute,
        values: valuesByAttribute.get(item.attribute._id.toString()) || [],
      })),
    },
  });
});