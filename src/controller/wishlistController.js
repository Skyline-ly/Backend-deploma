import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Wishlist from "../model/wishlist.js";
import Product from "../model/product.js";
import { getVariantImage } from "../util/productImage.js";

const isValidId = (id) => mongoose.isValidObjectId(id);

const findAvailableWishlistProduct = (productId) =>
  Product.findOne({
    _id: productId,
    status: { $in: ["approved", "published"] },
    deletedAt: null,
    isActive: true,
  }).select("name slug brand brandName options variants isActive deletedAt status");

export const getMyWishlist = asyncHandler(async (req, res) => {
  const wishlist = await Wishlist.findOne({ user: req.user.id }).populate({
    path: "products",
    select: "name slug brand brandName options variants isActive deletedAt status",
  });

  const products = [];

  if (wishlist) {
    for (const product of wishlist.products) {
      if (
        !product ||
        product.deletedAt ||
        product.isActive === false ||
        !["approved", "published"].includes(product.status)
      ) {
        continue;
      }

      const activeVariants = (product.variants || []).filter(
        (variant) => variant.isActive !== false
      );
      const representativeVariant = activeVariants[0] || null;

      products.push({
        _id: product._id,
        name: product.name,
        slug: product.slug,
        brandName: product.brandName,
        brand: product.brand,
        image: representativeVariant
          ? getVariantImage(product, representativeVariant)
          : null,
        minPrice: activeVariants.length
          ? Math.min(...activeVariants.map((variant) => Number(variant.price)))
          : product.minPrice,
        maxPrice: activeVariants.length
          ? Math.max(...activeVariants.map((variant) => Number(variant.price)))
          : product.maxPrice,
        isSoldOut: activeVariants.length
          ? activeVariants.every((variant) => variant.stock <= 0)
          : true,
      });
    }
  }

  res.status(200).json({
    success: true,
    data: {
      items: products,
      count: products.length,
    },
  });
});

export const addToWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.body;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const product = await findAvailableWishlistProduct(productId);
  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product is no longer available",
    });
  }

  let wishlist = await Wishlist.findOne({ user: req.user.id });
  if (!wishlist) {
    wishlist = await Wishlist.create({ user: req.user.id, products: [] });
  }

  if (!wishlist.products.some((id) => id.toString() === productId)) {
    wishlist.products.push(productId);
    await wishlist.save();
  }

  res.status(200).json({
    success: true,
    message: "Added to wishlist",
    data: { isWishlisted: true, count: wishlist.products.length },
  });
});

export const toggleWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.body;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  let wishlist = await Wishlist.findOne({ user: req.user.id });
  if (!wishlist) {
    wishlist = await Wishlist.create({ user: req.user.id, products: [] });
  }

  const index = wishlist.products.findIndex(
    (id) => id.toString() === productId
  );

  if (index >= 0) {
    wishlist.products.splice(index, 1);
  } else {
    const product = await findAvailableWishlistProduct(productId);
    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product is no longer available",
      });
    }
    wishlist.products.push(productId);
  }

  await wishlist.save();

  res.status(200).json({
    success: true,
    data: {
      isWishlisted: index < 0,
      count: wishlist.products.length,
    },
  });
});

export const removeFromWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.params;

  if (!isValidId(productId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  const wishlist = await Wishlist.findOne({ user: req.user.id });
  if (!wishlist) {
    return res.status(200).json({
      success: true,
      message: "Removed from wishlist",
      data: { isWishlisted: false, count: 0 },
    });
  }

  wishlist.products = wishlist.products.filter(
    (id) => id.toString() !== productId
  );
  await wishlist.save();

  res.status(200).json({
    success: true,
    message: "Removed from wishlist",
    data: { isWishlisted: false, count: wishlist.products.length },
  });
});
