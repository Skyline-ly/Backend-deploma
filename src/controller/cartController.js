import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Cart from "../model/cart.js";
import Product from "../model/product.js";

const isValidId = (id) => mongoose.isValidObjectId(id);

export const getMyCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ user: req.user.id }).populate({
    path: "items.product",
    select: "name slug options variants isActive deletedAt status",
  });

  if (!cart) {
    return res.status(200).json({
      success: true,
      data: { items: [], totalItems: 0, totalPrice: 0 },
    });
  }

  let changed = false;
  let totalItems = 0;
  let totalPrice = 0;
  const formattedItems = [];
  const validItems = [];

  for (const item of cart.items) {
    const product = item.product;

    const isValidProduct =
      product &&
      !product.deletedAt &&
      product.isActive !== false &&
      ["approved", "published"].includes(product.status);

    if (!isValidProduct) {
      changed = true;
      continue;
    }

    const variant = product.variants.id(item.variant);
    if (!variant || variant.isActive === false) {
      changed = true;
      continue;
    }

    let itemImage = variant.image?.url ? variant.image : null;

    if (!itemImage && product.options?.length) {
      for (const opt of product.options) {
        const comboMatch = (variant.combination || []).find(
          (c) => String(c.attribute) === String(opt.attribute)
        );

        if (comboMatch) {
          const valObj = (opt.values || []).find(
            (v) => v.value === comboMatch.value && v.image?.url
          );

          if (valObj) {
            itemImage = valObj.image;
            break;
          }
        }
      }
    }

    if (!itemImage && product.options?.length) {
      for (const opt of product.options) {
        const firstImg = (opt.values || []).find((v) => v.image?.url);
        if (firstImg) {
          itemImage = firstImg.image;
          break;
        }
      }
    }

    const itemTotal = Number(variant.price) * Number(item.quantity);
    totalItems += item.quantity;
    totalPrice += itemTotal;

    formattedItems.push({
      _id: item._id,
      productId: product._id,
      name: product.name,
      slug: product.slug,
      variantId: variant._id,
      combination: variant.combination,
      image: itemImage,
      price: variant.price,
      stock: variant.stock,
      quantity: item.quantity,
      subtotal: Number(itemTotal.toFixed(2)),
    });

    validItems.push(item);
  }

  if (changed) {
    cart.items = validItems;
    await cart.save();
  }

  res.status(200).json({
    success: true,
    data: {
      items: formattedItems,
      totalItems,
      totalPrice: Number(totalPrice.toFixed(2)),
    },
  });
});

export const addToCart = asyncHandler(async (req, res) => {
  const { productId, variantId, quantity = 1 } = req.body;

  if (!productId || !variantId) {
    return res.status(400).json({
      success: false,
      message: "productId and variantId are required",
    });
  }

  if (!isValidId(productId) || !isValidId(variantId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product or variant ID",
    });
  }

  const qty = Math.max(1, Number(quantity) || 1);

  const product = await Product.findOne({
    _id: productId,
    status: { $in: ["approved", "published"] },
    deletedAt: null,
    isActive: true,
  });

  if (!product) {
    return res.status(404).json({
      success: false,
      message: "Product is no longer available",
    });
  }

  const variant = product.variants.id(variantId);

  if (!variant || variant.isActive === false) {
    return res.status(404).json({
      success: false,
      message: "Variant not found or inactive",
    });
  }

  if (variant.stock < qty) {
    return res.status(400).json({
      success: false,
      message: `Only ${variant.stock} items left in stock`,
    });
  }

  let cart = await Cart.findOne({ user: req.user.id });

  if (!cart) {
    cart = await Cart.create({
      user: req.user.id,
      items: [],
    });
  }

  const existingItemIndex = cart.items.findIndex(
    (item) =>
      item.product.toString() === productId &&
      item.variant.toString() === variantId
  );

  if (existingItemIndex > -1) {
    const newQty = cart.items[existingItemIndex].quantity + qty;

    if (newQty > variant.stock) {
      return res.status(400).json({
        success: false,
        message: `Cannot add more. Only ${variant.stock} available`,
      });
    }

    cart.items[existingItemIndex].quantity = newQty;
    cart.items[existingItemIndex].price = variant.price;
  } else {
    cart.items.push({
      product: productId,
      variant: variantId,
      quantity: qty,
      price: variant.price,
    });
  }

  await cart.save();

  res.status(200).json({
    success: true,
    message: "Added to cart successfully",
    data: cart,
  });
});

export const updateCartItem = asyncHandler(async (req, res) => {
  const { itemId } = req.params;
  const { quantity } = req.body;

  if (!isValidId(itemId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid cart item ID",
    });
  }

  const qty = Number(quantity);

  if (!Number.isFinite(qty) || qty < 1) {
    return res.status(400).json({
      success: false,
      message: "Quantity must be at least 1",
    });
  }

  const cart = await Cart.findOne({ user: req.user.id });
  if (!cart) {
    return res.status(404).json({ success: false, message: "Cart not found" });
  }

  const item = cart.items.id(itemId);
  if (!item) {
    return res.status(404).json({ success: false, message: "Cart item not found" });
  }

  const product = await Product.findById(item.product);

  if (!product || product.deletedAt || !product.isActive || !["approved", "published"].includes(product.status)) {
    return res.status(400).json({
      success: false,
      message: "This product is no longer available",
    });
  }

  const variant = product.variants.id(item.variant);

  if (!variant || !variant.isActive) {
    return res.status(400).json({
      success: false,
      message: "This variant is no longer available",
    });
  }

  if (qty > variant.stock) {
    return res.status(400).json({
      success: false,
      message: `Only ${variant.stock} items available`,
    });
  }

  item.quantity = qty;
  item.price = variant.price;

  await cart.save();

  res.status(200).json({
    success: true,
    message: "Cart updated",
    data: cart,
  });
});

export const removeFromCart = asyncHandler(async (req, res) => {
  const { itemId } = req.params;

  if (!isValidId(itemId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid cart item ID",
    });
  }

  const cart = await Cart.findOne({ user: req.user.id });

  if (!cart) {
    return res.status(404).json({
      success: false,
      message: "Cart not found",
    });
  }

  cart.items = cart.items.filter((item) => item._id.toString() !== itemId);

  await cart.save();

  res.status(200).json({
    success: true,
    message: "Item removed from cart",
    data: cart,
  });
});

export const clearCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ user: req.user.id });

  if (!cart) {
    return res.status(404).json({
      success: false,
      message: "Cart not found",
    });
  }

  cart.items = [];
  await cart.save();

  res.status(200).json({
    success: true,
    message: "Cart cleared",
    data: cart,
  });
});
