import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Cart from "../model/cart.js";
import Order from "../model/order.js";
import Product from "../model/product.js";
import User from "../model/user.js";
import DeliveryCompany from "../model/delivery.js";
import { buildDateRange } from "../util/query.js";
import { getVariantImage } from "../util/productImage.js";

const isValidId = (id) => mongoose.isValidObjectId(id);

const SELLER_TRANSITIONS = {
  Paid: ["Confirmed"],
  Confirmed: ["Processing"],
  Processing: ["Ready for Pickup"],
  "Ready for Pickup": ["Picked Up"],
  "Picked Up": ["Completed"],
};

async function restockItems(items = []) {
  for (const item of items) {
    const product = await Product.findById(item.product);
    if (!product) continue;
    const variant = product.variants.id(item.variant);
    if (variant) {
      variant.stock += item.quantity;
      await product.save();
    }
  }
}

export const createOrderFromCart = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const { addressId, deliveryCompanyId, note = "" } = req.body;

  const user = await User.findById(userId);
  const address = user?.addresses?.id(addressId);
  if (!address) {
    return res.status(400).json({
      success: false,
      message: "Please select a valid delivery address",
    });
  }

  const delivery = await DeliveryCompany.findOne({
    _id: deliveryCompanyId,
    isActive: true,
    deletedAt: null,
  });
  if (!delivery) {
    return res.status(400).json({
      success: false,
      message: "Please select an active delivery company",
    });
  }

  const cart = await Cart.findOne({ user: userId }).populate({
    path: "items.product",
    select: "name slug seller options variants isActive deletedAt status",
  });

  if (!cart || !cart.items.length) {
    return res.status(400).json({
      success: false,
      message: "Cart is empty",
    });
  }

  const orderItems = [];
  let subtotal = 0;

  for (const item of cart.items) {
    const product = item.product;

    if (
      !product ||
      product.deletedAt ||
      product.isActive === false ||
      !["approved", "published"].includes(product.status)
    ) {
      return res.status(400).json({
        success: false,
        message: "One or more items in your cart are no longer available",
      });
    }

    const variant = product.variants.id(item.variant);
    if (!variant || variant.isActive === false) {
      return res.status(400).json({
        success: false,
        message: `Variant not found or inactive for product ${product.name}`,
      });
    }

    if (variant.stock < item.quantity) {
      return res.status(400).json({
        success: false,
        message: `Only ${variant.stock} items left for ${product.name}`,
      });
    }

    const itemTotal = Number(
      (Number(variant.price) * Number(item.quantity)).toFixed(2)
    );
    subtotal = Number((subtotal + itemTotal).toFixed(2));

    orderItems.push({
      product: product._id,
      variant: variant._id,
      seller: product.seller,
      name: product.name,
      sku: variant.sku || "",
      combinationKey: variant.combinationKey || "",
      quantity: item.quantity,
      price: variant.price,
      total: itemTotal,
      image: getVariantImage(product, variant) || { url: "", publicId: "" },
    });
  }

  const sellerId = orderItems[0].seller;
  const shippingFee = Number(delivery.fee || 0);
  const totalAmount = Number((subtotal + shippingFee).toFixed(2));

  const order = await Order.create({
    user: userId,
    seller: sellerId,
    items: orderItems,
    shippingAddress: {
      label: address.label || "",
      recipientName: address.recipientName,
      phone: address.phone,
      street: address.street,
      city: address.city,
      province: address.province || "",
    },
    deliveryCompany: {
      companyId: delivery._id,
      name: delivery.name,
      fee: shippingFee,
      estimatedDays: delivery.estimatedDays || "",
    },
    note: note.trim(),
    subtotal,
    shippingFee,
    tax: 0,
    discount: 0,
    totalAmount,
    status: "Pending",
    payment: {
      method: "khqr",
      status: "pending",
    },
  });

  res.status(201).json({
    success: true,
    message: "Order created, proceed to Bakong KHQR payment",
    data: {
      orderId: order._id,
      orderNo: order.orderNo,
      totalAmount: order.totalAmount,
      status: order.status,
    },
  });
});

export const getMyOrders = asyncHandler(async (req, res) => {
  const filter = { user: req.user.id };
  if (req.query.status) filter.status = req.query.status;

  const orders = await Order.find(filter)
    .populate("seller", "username email")
    .populate({ path: "items.product", select: "options variants" })
    .sort("-createdAt");

  for (const order of orders) {
    for (const item of order.items || []) {
      const product = item.product;
      if (product && !item.image?.url) {
        const variant = product.variants?.find(
          (entry) => String(entry._id) === String(item.variant)
        );
        const image = getVariantImage(product, variant);
        if (image?.url) item.image = image;
      }

      if (product?._id) item.product = product._id;
    }
  }

  res.status(200).json({ success: true, data: orders });
});

export const cancelMyOrder = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  if (!isValidId(orderId)) {
    return res.status(400).json({ success: false, message: "Invalid order ID" });
  }

  const order = await Order.findOne({ _id: orderId, user: req.user.id });
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  if (!["Pending", "Paid"].includes(order.status)) {
    return res.status(400).json({
      success: false,
      message: "Order cannot be cancelled after seller confirms it",
    });
  }

  const wasPaid = order.payment.status === "paid";
  order.status = "Cancelled";
  if (wasPaid) {
    order.payment.status = "refund_pending";
  }
  await order.save();

  if (wasPaid) {
    await restockItems(order.items);
  }

  res.status(200).json({
    success: true,
    message: wasPaid
      ? "Order cancelled and marked for Admin refund"
      : "Order cancelled",
    data: order,
  });
});

export const getSellerOrders = asyncHandler(async (req, res) => {
  const filter = { seller: req.user.id };
  if (req.query.status) filter.status = req.query.status;

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) filter.createdAt = range;

  const orders = await Order.find(filter)
    .populate("user", "username email")
    .sort("-createdAt");

  res.status(200).json({ success: true, data: orders });
});

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const { status, trackingCode } = req.body;

  if (!isValidId(orderId)) {
    return res.status(400).json({ success: false, message: "Invalid order ID" });
  }

  const order = await Order.findOne({ _id: orderId, seller: req.user.id });
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  if (status === "Cancelled") {
    if (["Picked Up", "Completed", "Cancelled"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: "Cannot cancel an order after pickup",
      });
    }
    const wasPaid = order.payment.status === "paid";
    order.status = "Cancelled";
    if (wasPaid) {
      order.payment.status = "refund_pending";
    }
    await order.save();
    if (wasPaid) await restockItems(order.items);

    return res.status(200).json({
      success: true,
      message: "Order cancelled by seller",
      data: order,
    });
  }

  const allowed = SELLER_TRANSITIONS[order.status] || [];
  if (!allowed.includes(status)) {
    return res.status(400).json({
      success: false,
      message: `Cannot move order from ${order.status} to ${status}`,
    });
  }

  if (status === "Completed") {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload a delivery proof image to complete this order",
      });
    }
    order.deliveryProof = {
      url: req.file.path,
      publicId: req.file.filename || "",
    };
    if (order.payment.status === "paid") {
      order.payoutStatus = "ready_for_payout";
    }
  }

  if (status === "Confirmed" && !order.confirmedAt) {
    order.confirmedAt = new Date();
  }

  if (trackingCode?.trim()) {
    order.trackingCode = trackingCode.trim();
  }

  order.status = status;
  await order.save();

  res.status(200).json({
    success: true,
    message: `Order updated to ${status}`,
    data: order,
  });
});

export const getAdminOrders = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) filter.createdAt = range;

  const orders = await Order.find(filter)
    .populate("user", "username email")
    .populate("seller", "username email sellerBankInfo")
    .sort("-createdAt");

  res.status(200).json({ success: true, data: orders });
});

export const adminCancelOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.orderId);
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  if (["Completed", "Cancelled"].includes(order.status)) {
    return res.status(400).json({
      success: false,
      message: "Order is already Completed or Cancelled",
    });
  }

  const wasPaid = order.payment.status === "paid";
  order.status = "Cancelled";
  if (wasPaid) {
    order.payment.status = "refund_pending";
  }
  await order.save();

  if (wasPaid) {
    await restockItems(order.items);
  }

  res.status(200).json({
    success: true,
    message: "Order cancelled by Admin",
    data: order,
  });
});
