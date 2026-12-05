import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import {
  createSlug,
  createCombinationKey,
  generateCombinations,
} from "../util/variantHelper.js";
import ProductType from "../model/productType.js";
import Product from "../model/product.js";
import Brand from "../model/brand.js";
import buildQuery, { buildDateRange, isAllowedSort } from "../util/query.js";
import User from "../model/user.js";

const PRIVATE_FIELDS =
  "-rejectionReason -reviewedBy -reviewedAt -pendingRevision";

const PUBLIC_STATUSES = ["approved", "published"];
const LIVE_STATUSES = ["approved", "published"];
const EDITABLE_FIRST_STATUSES = ["draft", "rejected"];
const NEW_ARRIVAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const isLive = (product) => LIVE_STATUSES.includes(product.status);

const isValidId = (id) => mongoose.isValidObjectId(id);

const escapeRegex = (str) =>
  String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const latestApp = (apps = []) => {
  if (!apps?.length) return null;
  return [...apps].sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  )[0];
};

const resolveBrandAndSpecs = async (brandId, rawSpecs) => {
  let brand = null;
  let brandName = "";

  if (brandId && isValidId(brandId)) {
    const brandDoc = await Brand.findById(brandId).select("name");
    if (brandDoc) {
      brand = brandDoc._id;
      brandName = brandDoc.name;
    }
  }

  let specifications = [];
  if (Array.isArray(rawSpecs)) {
    specifications = rawSpecs
      .filter(
        (s) =>
          s && String(s.label || "").trim() && String(s.value || "").trim()
      )
      .map((s) => ({
        label: String(s.label).trim(),
        value: String(s.value).trim(),
      }));
  }

  return { brand, brandName, specifications };
};

const assertActiveForEdit = (product) => {
  if (product.isActive === false && isLive(product)) {
    const err = new Error(
      "Product is deactivated. Activate it before making changes."
    );
    err.statusCode = 400;
    throw err;
  }
};

const buildPendingBase = (product) => {
  const prev =
    product.pendingRevision?.toObject?.() || product.pendingRevision;

  return {
    name: prev?.name ?? product.name,
    description: prev?.description ?? product.description,
    brand: prev?.brand ?? product.brand ?? null,
    brandName: prev?.brandName ?? product.brandName ?? "",
    specifications: prev?.specifications ?? product.specifications ?? [],
    options: prev?.options ?? product.options,
    variants: prev?.variants ?? product.variants,
    status: "pending",
    rejectionReason: undefined,
    submittedAt: new Date(),
    reviewedBy: undefined,
    reviewedAt: undefined,
  };
};

const getAttrId = (attr) => attr?._id || attr;

const getOptionsSource = (product) =>
  isLive(product) && product.pendingRevision?.options?.length
    ? product.pendingRevision.options
    : product.options || [];

const calculatePriceRange = (variants = []) => {
  const active = variants.filter((v) => v.isActive !== false);
  if (!active.length) return { minPrice: undefined, maxPrice: undefined };
  return {
    minPrice: Math.min(...active.map((v) => v.price)),
    maxPrice: Math.max(...active.map((v) => v.price)),
  };
};

const buildCombinationKey = (combo = []) =>
  createCombinationKey(
    combo.map((c) => ({
      attribute: getAttrId(c.attribute).toString(),
      value: String(c.value ?? "").trim(),
    }))
  );

const normalizeCombination = (combo = []) =>
  combo.map((c) => ({
    attribute: getAttrId(c.attribute),
    value: String(c.value ?? "").trim(),
    ...(c.optionValueId ? { optionValueId: c.optionValueId } : {}),
  }));

const validateProductOwnership = (productId, sellerId) =>
  Product.findOne({
    _id: productId,
    seller: sellerId,
    deletedAt: null,
  });

export const createProduct = asyncHandler(async (req, res) => {
  const {
    name,
    description,
    productType,
    brand: brandId,
    specifications: rawSpecs,
  } = req.body;
  const sellerId = req.user.id;

  if (!name?.trim() || !productType) {
    return res.status(400).json({
      success: false,
      message: "Name and productType are required",
    });
  }

  if (!isValidId(productType)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product type ID",
    });
  }

  const productTypeDoc = await ProductType.findOne({
    _id: productType,
    deletedAt: null,
    isActive: true,
  }).populate("attributes.attribute", "name code inputType");

  if (!productTypeDoc) {
    return res.status(404).json({
      success: false,
      message: "Product type not found or inactive",
    });
  }

  const slug = createSlug(name.trim());

  const existing = await Product.findOne({
    seller: sellerId,
    slug,
    deletedAt: null,
  });

  if (existing) {
    return res.status(409).json({
      success: false,
      message: "You already have a product with this name",
    });
  }

  const { brand, brandName, specifications } = await resolveBrandAndSpecs(
    brandId,
    rawSpecs
  );

  const product = await Product.create({
    name: name.trim(),
    slug,
    description: description?.trim() || "",
    productType,
    seller: sellerId,
    category: productTypeDoc.category,
    brand,
    brandName,
    specifications,
    status: "draft",
    isActive: true,
    options: [],
    variants: [],
    hasVariants: false,
    pendingRevision: null,
  });

  res.status(201).json({
    success: true,
    message: "Product created successfully",
    data: {
      product,
      availableAttributes: productTypeDoc.attributes.filter((a) => a.isVariant),
    },
  });
});

export const updateProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const {
    name,
    description,
    brand: brandId,
    specifications: rawSpecs,
  } = req.body;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await validateProductOwnership(productId, req.user.id);

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  try {
    assertActiveForEdit(product);
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message,
    });
  }

  if (name !== undefined && typeof name !== "string") {
    return res.status(400).json({
      success: false,
      message: "Product name must be a string",
    });
  }

  if (description !== undefined && typeof description !== "string") {
    return res.status(400).json({
      success: false,
      message: "Description must be a string",
    });
  }

  if (isLive(product)) {
    const next = buildPendingBase(product);

    if (name !== undefined) {
      const trimmed = name.trim();
      if (!trimmed) {
        return res.status(400).json({
          success: false,
          message: "Name cannot be empty",
        });
      }
      next.name = trimmed;
    }

    if (description !== undefined) {
      next.description = description.trim();
    }

    if (brandId !== undefined || rawSpecs !== undefined) {
      const resolved = await resolveBrandAndSpecs(
        brandId !== undefined ? brandId : next.brand,
        rawSpecs !== undefined ? rawSpecs : next.specifications
      );
      next.brand = resolved.brand;
      next.brandName = resolved.brandName;
      next.specifications = resolved.specifications;
    }

    next.status = "pending";
    next.submittedAt = new Date();
    next.rejectionReason = undefined;

    product.pendingRevision = next;
    await product.save();

    return res.status(200).json({
      success: true,
      message:
        "Content changes submitted for approval. Customers still see the current live product.",
      data: {
        live: {
          name: product.name,
          description: product.description,
          brand: product.brand,
          brandName: product.brandName,
          specifications: product.specifications,
          status: product.status,
          isActive: product.isActive,
        },
        pendingRevision: product.pendingRevision,
      },
    });
  }

  if (!EDITABLE_FIRST_STATUSES.includes(product.status)) {
    return res.status(400).json({
      success: false,
      message: "Only draft or rejected products can be edited directly",
    });
  }

  if (name !== undefined) {
    const trimmed = name.trim();
    if (!trimmed) {
      return res.status(400).json({
        success: false,
        message: "Name cannot be empty",
      });
    }

    const slug = createSlug(trimmed);
    const duplicate = await Product.findOne({
      _id: { $ne: productId },
      seller: req.user.id,
      slug,
      deletedAt: null,
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "You already have a product with this name",
      });
    }

    product.name = trimmed;
    product.slug = slug;
  }

  if (description !== undefined) {
    product.description = description.trim();
  }

  if (brandId !== undefined || rawSpecs !== undefined) {
    const resolved = await resolveBrandAndSpecs(
      brandId !== undefined ? brandId : product.brand,
      rawSpecs !== undefined ? rawSpecs : product.specifications
    );
    product.brand = resolved.brand;
    product.brandName = resolved.brandName;
    product.specifications = resolved.specifications;
  }

  if (product.status === "rejected") {
    product.status = "draft";
  }

  await product.save();

  res.status(200).json({
    success: true,
    message: "Product updated successfully",
    data: product,
  });
});

export const updateVariations = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const sellerId = req.user.id;

  let options = [];
  try {
    options =
      typeof req.body.options === "string"
        ? JSON.parse(req.body.options)
        : req.body.options || [];
  } catch {
    return res.status(400).json({
      success: false,
      message: "Invalid options format",
    });
  }

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  if (!Array.isArray(options)) {
    return res.status(400).json({
      success: false,
      message: "Options must be an array",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: sellerId,
    deletedAt: null,
  }).populate({
    path: "productType",
    populate: {
      path: "attributes.attribute",
      select: "name code inputType",
    },
  });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  try {
    assertActiveForEdit(product);
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message,
    });
  }

  if (!isLive(product) && !EDITABLE_FIRST_STATUSES.includes(product.status)) {
    return res.status(400).json({
      success: false,
      message: "Cannot edit variations in current status",
    });
  }

  if (!product.productType || product.productType.deletedAt) {
    return res.status(400).json({
      success: false,
      message: "Product type is missing or deleted",
    });
  }

  const allowedAttributeIds = product.productType.attributes
    .filter((a) => a.isVariant)
    .map((a) => getAttrId(a.attribute).toString());

  const files = req.files || [];
  const processedOptions = [];
  const seenAttributes = new Set();

  for (const opt of options) {
    if (!isValidId(opt.attribute)) {
      return res.status(400).json({
        success: false,
        message: "Invalid attribute ID",
      });
    }

    const attributeId = opt.attribute.toString();

    if (seenAttributes.has(attributeId)) {
      return res.status(400).json({
        success: false,
        message: "Duplicate variation attributes are not allowed",
      });
    }
    seenAttributes.add(attributeId);

    if (!allowedAttributeIds.includes(attributeId)) {
      return res.status(400).json({
        success: false,
        message: "Attribute is not allowed as variant for this product type",
      });
    }

    if (!Array.isArray(opt.values) || opt.values.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Each option must have at least one value",
      });
    }

    const seenValues = new Set();
    const processedValues = [];

    for (let i = 0; i < opt.values.length; i++) {
      const value = opt.values[i];
      const trimmedValue = String(value.value ?? "").trim();

      if (!trimmedValue) {
        return res.status(400).json({
          success: false,
          message: "Variation values cannot be empty",
        });
      }

      const normalizedValue = trimmedValue.toLowerCase();
      if (seenValues.has(normalizedValue)) {
        return res.status(400).json({
          success: false,
          message: `Duplicate variation value: ${trimmedValue}`,
        });
      }
      seenValues.add(normalizedValue);

      const fieldName = `image_${attributeId}_${i}`;
      const file = files.find((f) => f.fieldname === fieldName);

      let image = value.image;
      if (file) {
        image = {
          url: file.path,
          publicId: file.filename,
        };
      }

      processedValues.push({
        value: trimmedValue,
        slug: createSlug(trimmedValue),
        image: image || undefined,
        sortOrder: i,
      });
    }

    processedOptions.push({
      attribute: attributeId,
      values: processedValues,
    });
  }

  if (isLive(product)) {
    const next = buildPendingBase(product);
    next.options = processedOptions;
    next.variants = [];
    next.status = "pending";
    next.submittedAt = new Date();
    next.rejectionReason = undefined;

    product.pendingRevision = next;
    await product.save();

    return res.status(200).json({
      success: true,
      message:
        "Variations updated in pending revision. Please generate and save variants.",
      data: product.pendingRevision,
    });
  }

  product.options = processedOptions;
  product.variants = [];
  product.hasVariants = false;
  product.minPrice = undefined;
  product.maxPrice = undefined;

  if (product.status === "rejected") {
    product.status = "draft";
  }

  await product.save();

  res.status(200).json({
    success: true,
    message: "Variations updated. Please generate and save variants.",
    data: product,
  });
});

export const generateVariants = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: req.user.id,
    deletedAt: null,
  })
    .populate("options.attribute", "code name")
    .populate("pendingRevision.options.attribute", "code name");

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  const optionsSource = getOptionsSource(product);

  if (!optionsSource?.length) {
    return res.status(400).json({
      success: false,
      message: "Please configure product options first",
    });
  }

  const combinations = generateCombinations(optionsSource);

  const result = combinations.map((combo) => {
    const combination = normalizeCombination(combo);
    return {
      combination,
      combinationKey: buildCombinationKey(combo),
      price: 0,
      stock: 0,
      sku: "",
    };
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});

export const saveVariants = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const { variants = [] } = req.body;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  if (!Array.isArray(variants)) {
    return res.status(400).json({
      success: false,
      message: "Variants must be an array",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: req.user.id,
    deletedAt: null,
  })
    .populate("options.attribute", "code")
    .populate("pendingRevision.options.attribute", "code");

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  try {
    assertActiveForEdit(product);
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message,
    });
  }

  if (!isLive(product) && !EDITABLE_FIRST_STATUSES.includes(product.status)) {
    return res.status(400).json({
      success: false,
      message: "Cannot save variants in current status",
    });
  }

  const optionsForKeys = getOptionsSource(product);

  if (!optionsForKeys?.length) {
    return res.status(400).json({
      success: false,
      message: "Please configure product options first",
    });
  }

  const allowedKeys = new Set(
    generateCombinations(optionsForKeys).map((combo) =>
      buildCombinationKey(combo)
    )
  );

  const processedVariants = [];
  const seenKeys = new Set();

  for (const v of variants) {
    const combination = normalizeCombination(
      Array.isArray(v.combination) ? v.combination : []
    );

    if (!combination.length) {
      return res.status(400).json({
        success: false,
        message: "Variant combination is required",
      });
    }

    const combinationKey =
      v.combinationKey || buildCombinationKey(combination);

    if (!allowedKeys.has(combinationKey)) {
      return res.status(400).json({
        success: false,
        message: `Invalid combination: ${combinationKey}`,
      });
    }

    if (seenKeys.has(combinationKey)) {
      return res.status(400).json({
        success: false,
        message: `Duplicate combination: ${combinationKey}`,
      });
    }
    seenKeys.add(combinationKey);

    const isActiveRow = v.isActive !== false;
    const price = isActiveRow ? Number(v.price) : 0;
    const stock = isActiveRow ? Number(v.stock) : 0;

    if (!Number.isFinite(price) || price < 0) {
      return res.status(400).json({
        success: false,
        message: `Invalid price for combination: ${combinationKey}`,
      });
    }

    if (!Number.isFinite(stock) || stock < 0) {
      return res.status(400).json({
        success: false,
        message: `Invalid stock for combination: ${combinationKey}`,
      });
    }

    let compareAtPrice;
    if (
      isActiveRow &&
      v.compareAtPrice !== undefined &&
      v.compareAtPrice !== null &&
      v.compareAtPrice !== ""
    ) {
      compareAtPrice = Number(v.compareAtPrice);
      if (!Number.isFinite(compareAtPrice) || compareAtPrice < 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid compare-at price for combination: ${combinationKey}`,
        });
      }
    }

    processedVariants.push({
      combination,
      combinationKey,
      sku: isActiveRow ? v.sku?.trim() || "" : "",
      price,
      compareAtPrice,
      stock,
      image: v.image || undefined,
      isActive: isActiveRow,
    });
  }

  const activeRows = processedVariants.filter((v) => v.isActive);

  if (activeRows.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Please check at least one variant combination to sell",
    });
  }

  if (activeRows.some((v) => v.price <= 0)) {
    return res.status(400).json({
      success: false,
      message: "All active variants must have a valid price greater than 0",
    });
  }

  if (isLive(product)) {
    const next = buildPendingBase(product);
    next.options = optionsForKeys;
    next.variants = processedVariants;
    next.status = "pending";
    next.submittedAt = new Date();
    next.rejectionReason = undefined;

    product.pendingRevision = next;
    await product.save();

    return res.status(200).json({
      success: true,
      message: "Variant changes pending approval. Live product unchanged.",
      data: product.pendingRevision,
    });
  }

  const priceRange = calculatePriceRange(processedVariants);
  product.variants = processedVariants;
  product.hasVariants = activeRows.length > 0;
  product.minPrice = priceRange.minPrice;
  product.maxPrice = priceRange.maxPrice;

  if (product.status === "rejected") {
    product.status = "draft";
  }

  await product.save();

  const result = await Product.findById(product._id)
    .populate("options.attribute", "name code inputType")
    .populate("variants.combination.attribute", "name code");

  res.status(200).json({
    success: true,
    message: "Variants saved successfully",
    data: result,
  });
});

export const updateLiveStockPrice = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const { variants } = req.body;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  if (!Array.isArray(variants) || variants.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Variants array is required: [{ variantId, price?, stock? }]",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: req.user.id,
    deletedAt: null,
  });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (!isLive(product)) {
    return res.status(400).json({
      success: false,
      message: "Only live products can update stock and price immediately",
    });
  }

  try {
    assertActiveForEdit(product);
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message,
    });
  }

  const seenVariantIds = new Set();

  for (const row of variants) {
    if (!isValidId(row.variantId)) {
      return res.status(400).json({
        success: false,
        message: `Invalid variant ID: ${row.variantId}`,
      });
    }

    if (seenVariantIds.has(row.variantId.toString())) {
      return res.status(400).json({
        success: false,
        message: "Duplicate variant update is not allowed",
      });
    }
    seenVariantIds.add(row.variantId.toString());

    const variant = product.variants.id(row.variantId);
    if (!variant || variant.isActive === false) {
      return res.status(400).json({
        success: false,
        message: `Variant not found or inactive: ${row.variantId}`,
      });
    }

    if (row.stock !== undefined) {
      const stock = Number(row.stock);
      if (!Number.isFinite(stock) || stock < 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid stock",
        });
      }
      variant.stock = stock;
    }

    if (row.price !== undefined) {
      const price = Number(row.price);
      if (!Number.isFinite(price) || price <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid price",
        });
      }
      variant.price = price;
    }
  }

  const priceRange = calculatePriceRange(product.variants);
  product.minPrice = priceRange.minPrice;
  product.maxPrice = priceRange.maxPrice;
  await product.save();

  res.status(200).json({
    success: true,
    message: "Price/stock updated immediately",
    data: product,
  });
});

export const setProductActive = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const { isActive } = req.body;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  if (typeof isActive !== "boolean") {
    return res.status(400).json({
      success: false,
      message: "isActive must be a boolean",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: req.user.id,
    deletedAt: null,
  });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (isActive === true && !isLive(product)) {
    return res.status(400).json({
      success: false,
      message:
        "Only approved/published products can be activated for customers",
    });
  }

  product.isActive = isActive;
  await product.save();

  res.status(200).json({
    success: true,
    message: isActive
      ? "Product activated (visible to customers)"
      : "Product deactivated (hidden; editing locked until activated)",
    data: {
      id: product._id,
      isActive: product.isActive,
      status: product.status,
    },
  });
});

export const submitProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: req.user.id,
    deletedAt: null,
  });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (isLive(product)) {
    return res.status(400).json({
      success: false,
      message:
        "Product is already live. Content changes use pending revision.",
    });
  }

  if (!EDITABLE_FIRST_STATUSES.includes(product.status)) {
    return res.status(400).json({
      success: false,
      message: "Only draft or rejected products can be submitted",
    });
  }

  if (!product.variants?.length) {
    return res.status(400).json({
      success: false,
      message: "Please add at least one variant before submitting",
    });
  }

  const activeVariants = product.variants.filter((v) => v.isActive !== false);

  if (!activeVariants.length) {
    return res.status(400).json({
      success: false,
      message: "At least one active variant is required",
    });
  }

  const invalid = activeVariants.find(
    (v) => !Number.isFinite(Number(v.price)) || Number(v.price) <= 0
  );

  if (invalid) {
    return res.status(400).json({
      success: false,
      message: "All active variants must have a valid price greater than 0",
    });
  }

  const priceRange = calculatePriceRange(product.variants);
  product.minPrice = priceRange.minPrice;
  product.maxPrice = priceRange.maxPrice;
  product.hasVariants = product.variants.length > 0;
  product.status = "pending";
  product.rejectionReason = undefined;
  product.pendingRevision = null;

  await product.save();

  res.status(200).json({
    success: true,
    message: "Product submitted for approval",
    data: product,
  });
});

export const getMyProducts = asyncHandler(async (req, res) => {
  if (
    !isAllowedSort(req.query.sort, [
      "name",
      "createdAt",
      "minPrice",
      "maxPrice",
    ])
  ) {
    return res.status(400).json({
      success: false,
      message: "Sort must be name, createdAt, minPrice, or maxPrice",
    });
  }

  const { query, sort, skip, limit, page } = buildQuery(req.query, {
    searchFields: ["name", "brandName"],
    filterFields: ["status", "isActive", "productType", "category", "brand"],
    defaultSort: "-createdAt",
  });

  query.seller = req.user.id;
  query.deletedAt = req.query.trash === "true" ? { $ne: null } : null;

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) query.createdAt = range;

  const [products, total] = await Promise.all([
    Product.find(query)
      .populate("productType", "name")
      .populate("category", "name")
      .populate("brand", "name")
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Product.countDocuments(query),
  ]);

  res.status(200).json({
    success: true,
    data: products,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

export const getProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: req.user.id,
    deletedAt: null,
  })
    .populate("productType", "name attributes")
    .populate("category", "name")
    .populate("brand", "name specFields")
    .populate("options.attribute", "name code inputType")
    .populate("variants.combination.attribute", "name code");

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  res.status(200).json({
    success: true,
    data: product,
  });
});

export const softDeleteProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOneAndUpdate(
    { _id: productId, seller: req.user.id, deletedAt: null },
    { isActive: false, deletedAt: new Date() },
    { new: true }
  );

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found or already deleted",
    });
  }

  res.status(200).json({
    success: true,
    message: "Product moved to trash",
    data: product,
  });
});

export const restoreProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOneAndUpdate(
    { _id: productId, seller: req.user.id, deletedAt: { $ne: null } },
    { isActive: true, deletedAt: null },
    { new: true }
  );

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Deleted product not found",
    });
  }

  res.status(200).json({
    success: true,
    message: "Product restored successfully",
    data: product,
  });
});

export const hardDeleteProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOneAndDelete({
    _id: productId,
    seller: req.user.id,
    deletedAt: { $ne: null },
  });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found in trash. Move it to trash first.",
    });
  }

  res.status(200).json({
    success: true,
    message: "Product permanently deleted",
  });
});

export const getAllProducts = asyncHandler(async (req, res) => {
  const { query, sort, skip, limit, page } = buildQuery(req.query, {
    searchFields: ["name", "brandName"],
    filterFields: ["productType", "category", "brand"],
    defaultSort: "-createdAt",
  });

  const { sellerId } = req.query;
  if (sellerId && !mongoose.isValidObjectId(sellerId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid seller ID",
    });
  }

  const approvedSellerIds = await User.find({
    role: "seller",
    sellerStatus: "approved",
  }).distinct("_id");

  if (sellerId) {
    query.seller = approvedSellerIds.find(
      (id) => id.toString() === sellerId
    ) || { $in: [] };
  } else {
    query.seller = { $in: approvedSellerIds };
  }
  query.status = { $in: PUBLIC_STATUSES };
  query.deletedAt = null;
  query.isActive = true;

  if (req.query.newArrivalsOnly === "true") {
    query.createdAt = {
      $gte: new Date(Date.now() - NEW_ARRIVAL_WINDOW_MS),
    };
  }

  const { minPrice, maxPrice } = req.query;
  if (minPrice !== undefined && Number.isFinite(Number(minPrice))) {
    query.maxPrice = { $gte: Number(minPrice) };
  }
  if (maxPrice !== undefined && Number.isFinite(Number(maxPrice))) {
    query.minPrice = { $lte: Number(maxPrice) };
  }

  const [products, total] = await Promise.all([
    Product.find(query)
      .select(PRIVATE_FIELDS)
      .populate("seller", "username")
      .populate("productType", "name")
      .populate("category", "name")
      .populate("brand", "name")
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    Product.countDocuments(query),
  ]);

  const data = products.map((p) => {
    const activeVariants = (p.variants || []).filter(
      (v) => v.isActive !== false
    );
    const totalStock = activeVariants.reduce(
      (sum, v) => sum + (Number(v.stock) || 0),
      0
    );

    let image = null;
    const firstWithImage = activeVariants.find((v) => v.image?.url);
    if (firstWithImage) image = firstWithImage.image;
    else if (p.options?.length) {
      for (const opt of p.options) {
        const valWithImg = (opt.values || []).find((v) => v.image?.url);
        if (valWithImg) {
          image = valWithImg.image;
          break;
        }
      }
    }

    return {
      _id: p._id,
      name: p.name,
      slug: p.slug,
      minPrice: p.minPrice,
      maxPrice: p.maxPrice,
      category: p.category,
      seller: p.seller,
      productType: p.productType,
      brand: p.brand,
      brandName: p.brandName,
      image,
      totalStock,
      isSoldOut: totalStock === 0,
    };
  });

  res.status(200).json({
    success: true,
    data,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

export const getPublicProduct = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!mongoose.isValidObjectId(productId)) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid product ID" });
  }

  const product = await Product.findOne({
    _id: productId,
    status: { $in: PUBLIC_STATUSES },
    deletedAt: null,
    isActive: true,
  })
    .select(PRIVATE_FIELDS)
    .populate("seller", "username role sellerStatus")
    .populate("productType", "name")
    .populate("category", "name")
    .populate("brand", "name specFields")
    .populate("options.attribute", "name code inputType")
    .populate("variants.combination.attribute", "name code");

  if (
    !product ||
    !product.seller ||
    product.seller.role !== "seller" ||
    product.seller.sellerStatus !== "approved"
  ) {
    return res
      .status(404)
      .json({ success: false, message: "Product not found" });
  }

  const data = product.toObject();
  data.seller = { _id: data.seller._id, username: data.seller.username };
  data.variants = (data.variants || []).filter((v) => v.isActive !== false);

  res.status(200).json({ success: true, data });
});

export const getPendingProducts = asyncHandler(async (req, res) => {
  const { sort, skip, limit, page } = buildQuery(req.query, {
    searchFields: ["name", "brandName"],
    defaultSort: "-createdAt",
  });

  const filter = {
    deletedAt: null,
    $or: [{ status: "pending" }, { "pendingRevision.status": "pending" }],
  };

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) filter.createdAt = range;

  if (req.query.search?.trim()) {
    filter.name = {
      $regex: req.query.search.trim(),
      $options: "i",
    };
  }

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate("seller", "username email")
      .populate("productType", "name")
      .populate("brand", "name")
      .populate("options.attribute", "name code inputType")
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Product.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    message: "Pending products fetched successfully",
    data: products,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

export const approveProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOne({ _id: id, deletedAt: null });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (product.status !== "pending") {
    return res.status(400).json({
      success: false,
      message: "Only first-time pending products can be approved here",
    });
  }

  const activeVariants = (product.variants || []).filter(
    (v) => v.isActive !== false
  );

  if (!activeVariants.length) {
    return res.status(400).json({
      success: false,
      message: "Product must have at least one active variant",
    });
  }

  const invalid = activeVariants.find(
    (v) => !Number.isFinite(Number(v.price)) || Number(v.price) <= 0
  );

  if (invalid) {
    return res.status(400).json({
      success: false,
      message: "All active variants must have a valid price",
    });
  }

  const priceRange = calculatePriceRange(product.variants);
  product.minPrice = priceRange.minPrice;
  product.maxPrice = priceRange.maxPrice;
  product.status = "approved";
  product.isActive = true;
  product.rejectionReason = undefined;
  product.reviewedBy = req.user.id;
  product.reviewedAt = new Date();
  product.pendingRevision = null;

  await product.save();

  res.status(200).json({
    success: true,
    message: "Product approved and now live",
    data: product,
  });
});

export const rejectProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  if (!isValidId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  if (!reason?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Rejection reason is required",
    });
  }

  const product = await Product.findOne({ _id: id, deletedAt: null });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (product.status !== "pending") {
    return res.status(400).json({
      success: false,
      message: "Only first-time pending products can be rejected here",
    });
  }

  product.status = "rejected";
  product.rejectionReason = reason.trim();
  product.reviewedBy = req.user.id;
  product.reviewedAt = new Date();

  await product.save();

  res.status(200).json({
    success: true,
    message: "Product rejected",
    data: product,
  });
});

export const approveRevision = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOne({ _id: id, deletedAt: null });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (
    !product.pendingRevision ||
    product.pendingRevision.status !== "pending"
  ) {
    return res.status(400).json({
      success: false,
      message: "No pending content revision to approve",
    });
  }

  const rev = product.pendingRevision;

  if (rev.name) {
    product.name = rev.name;
    product.slug = createSlug(rev.name);
  }
  if (rev.description !== undefined) {
    product.description = rev.description;
  }
  if (rev.brand !== undefined) {
    product.brand = rev.brand;
    product.brandName = rev.brandName || "";
  }
  if (Array.isArray(rev.specifications)) {
    product.specifications = rev.specifications;
  }
  if (rev.options !== undefined) {
    product.options = rev.options;
  }
  if (rev.variants !== undefined) {
    product.variants = rev.variants;
    product.hasVariants = rev.variants.length > 0;
  }

  const priceRange = calculatePriceRange(product.variants);
  product.minPrice = priceRange.minPrice;
  product.maxPrice = priceRange.maxPrice;
  product.pendingRevision = null;
  product.reviewedBy = req.user.id;
  product.reviewedAt = new Date();

  await product.save();

  res.status(200).json({
    success: true,
    message: "Revision approved. Live product updated.",
    data: product,
  });
});

export const rejectRevision = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  if (!isValidId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  if (!reason?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Rejection reason is required",
    });
  }

  const product = await Product.findOne({ _id: id, deletedAt: null });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (
    !product.pendingRevision ||
    product.pendingRevision.status !== "pending"
  ) {
    return res.status(400).json({
      success: false,
      message: "No pending content revision to reject",
    });
  }

  product.pendingRevision.status = "rejected";
  product.pendingRevision.rejectionReason = reason.trim();
  product.pendingRevision.reviewedBy = req.user.id;
  product.pendingRevision.reviewedAt = new Date();

  await product.save();

  res.status(200).json({
    success: true,
    message: "Revision rejected. Live product unchanged.",
    data: product,
  });
});

export const getProductForReview = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (!isValidId(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOne({ _id: id, deletedAt: null })
    .populate("seller", "username email")
    .populate("productType", "name")
    .populate("category", "name")
    .populate("brand", "name specFields")
    .populate("options.attribute", "name code inputType")
    .populate("variants.combination.attribute", "name code");

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  res.status(200).json({
    success: true,
    data: product,
  });
});

export const dismissRevision = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await Product.findOne({
    _id: productId,
    seller: req.user.id,
    deletedAt: null,
  });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product not found",
    });
  }

  if (
    !product.pendingRevision ||
    product.pendingRevision.status !== "rejected"
  ) {
    return res.status(400).json({
      success: false,
      message: "No rejected revision to dismiss",
    });
  }

  product.pendingRevision = null;
  await product.save();

  res.status(200).json({
    success: true,
    message: "Rejected revision dismissed",
    data: product,
  });
});

export const getAllSellerShops = asyncHandler(async (req, res) => {
  const { search = "", status = "", page = 1, limit = 15 } = req.query;

  const filter = {
    sellerStatus: status ? status : { $in: ["approved", "suspended"] },
  };

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) filter.createdAt = range;

  if (search.trim()) {
    const escaped = escapeRegex(search.trim());
    filter.$or = [
      { username: { $regex: escaped, $options: "i" } },
      { email: { $regex: escaped, $options: "i" } },
    ];
  }

  const currentPage = Math.max(1, Number(page) || 1);
  const perPage = Math.min(100, Math.max(1, Number(limit) || 15));
  const skip = (currentPage - 1) * perPage;

  const [sellers, total] = await Promise.all([
    User.find(filter)
      .select("-password")
      .populate({
        path: "sellerApplications",
        options: { sort: { createdAt: -1 } },
      })
      .sort("-createdAt")
      .skip(skip)
      .limit(perPage)
      .lean(),
    User.countDocuments(filter),
  ]);

  const sellerIds = sellers.map((s) => s._id);

  const counts = await Product.aggregate([
    { $match: { seller: { $in: sellerIds }, deletedAt: null } },
    {
      $group: {
        _id: "$seller",
        totalProducts: { $sum: 1 },
        liveProducts: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ["$status", ["approved", "published"]] },
                  { $eq: ["$isActive", true] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

  const countMap = new Map(counts.map((c) => [c._id.toString(), c]));

  const shops = sellers.map((s) => {
    const app = latestApp(s.sellerApplications);
    const stat = countMap.get(s._id.toString()) || {
      totalProducts: 0,
      liveProducts: 0,
    };

    return {
      _id: s._id,
      username: s.username,
      email: s.email,
      role: s.role,
      sellerStatus: s.sellerStatus,
      shopName: app?.businessName || `${s.username}'s Shop`,
      businessPhone: app?.businessPhone || "—",
      businessAddress: app?.businessAddress || "—",
      applicationId: app?._id || null,
      totalProducts: stat.totalProducts,
      liveProducts: stat.liveProducts,
    };
  });

  res.status(200).json({
    success: true,
    data: {
      shops,
      total,
      page: currentPage,
      pages: Math.ceil(total / perPage) || 1,
    },
  });
});

export const getSellerShopProducts = asyncHandler(async (req, res) => {
  const { sellerId } = req.params;
  const { search = "", status = "" } = req.query;

  const seller = await User.findById(sellerId)
    .select("-password")
    .populate({
      path: "sellerApplications",
      options: { sort: { createdAt: -1 } },
    })
    .lean();

  if (!seller) {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  const filter = { seller: sellerId, deletedAt: null };

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) filter.createdAt = range;
  if (status) filter.status = status;

  if (search.trim()) {
    filter.name = {
      $regex: escapeRegex(search.trim()),
      $options: "i",
    };
  }

  const products = await Product.find(filter)
    .populate("category", "name")
    .populate("productType", "name")
    .populate("brand", "name")
    .sort("-createdAt")
    .lean();

  const app = latestApp(seller.sellerApplications);

  res.status(200).json({
    success: true,
    data: {
      shop: {
        _id: seller._id,
        username: seller.username,
        email: seller.email,
        sellerStatus: seller.sellerStatus,
        shopName: app?.businessName || `${seller.username}'s Shop`,
        businessPhone: app?.businessPhone || "—",
        businessAddress: app?.businessAddress || "—",
      },
      products,
    },
  });
});