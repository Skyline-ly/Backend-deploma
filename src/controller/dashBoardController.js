import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Category from "../model/category.js";
import Order from "../model/order.js";
import Product from "../model/product.js";
import User from "../model/user.js";

export const adminDashboard = asyncHandler(async (_req, res) => {
  const [
    totalEarnings,
    totalProducts,
    pendingProducts,
    processingOrders,
    completedOrders,
    totalCustomers,
    totalSellers,
    sellers,
  ] = await Promise.all([
    Order.aggregate([
      {
        $match: {
          "payment.status": "paid",
          status: { $ne: "Cancelled" },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$totalAmount" },
        },
      },
    ]),
    Product.countDocuments({ deletedAt: null }),
    Product.countDocuments({
      deletedAt: null,
      $or: [
        { status: "pending" },
        { "pendingRevision.status": "pending" },
      ],
    }),
    Order.countDocuments({ status: "Processing" }),
    Order.countDocuments({ status: "Completed" }),
    User.countDocuments({ role: "customer" }),
    User.countDocuments({ role: "seller" }),
    User.find({
      sellerStatus: { $in: ["approved", "suspended"] },
    })
      .select("_id")
      .populate({
        path: "sellerApplications",
        select: "businessProvince createdAt",
        options: { sort: { createdAt: -1 } },
      })
      .lean(),
  ]);

  const provinceCounts = new Map();
  for (const seller of sellers) {
    const province =
      seller.sellerApplications?.[0]?.businessProvince?.trim() ||
      "Province not provided";
    const key = province.toLocaleLowerCase();
    const current = provinceCounts.get(key);
    provinceCounts.set(key, {
      province: current?.province || province,
      count: (current?.count || 0) + 1,
    });
  }

  const shopsByProvince = [...provinceCounts.values()].sort(
    (a, b) => b.count - a.count || a.province.localeCompare(b.province)
  );

  res.status(200).json({
    success: true,
    data: {
      pendingProducts,
      totalShops: sellers.length,
      shopsByProvince,
      totalEarnings: totalEarnings[0]?.total ?? 0,
      totalProducts,
      pendingProducts,
      processingOrders,
      completedOrders,
      totalCustomers,
      totalSellers,
    },
  });
});

export const sellerDashboard = asyncHandler(async (req, res) => {
  const sellerId = new mongoose.Types.ObjectId(req.user.id);

  const [
    totalOrders,
    pendingOrders,
    totalProducts,
    totalEarnings,
    ordersByCategory,
  ] = await Promise.all([
    Order.countDocuments({ seller: sellerId }),
    Order.countDocuments({ seller: sellerId, status: "Pending" }),
    Product.countDocuments({ seller: sellerId, deletedAt: null }),
    Order.aggregate([
      {
        $match: {
          seller: sellerId,
          "payment.status": "paid",
          payoutStatus: "paid",
          status: { $ne: "Cancelled" },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$subtotal" },
        },
      },
    ]),
    Order.aggregate([
      {
        $match: {
          seller: sellerId,
          status: { $ne: "Cancelled" },
        },
      },
      { $unwind: "$items" },
      {
        $lookup: {
          from: Product.collection.name,
          localField: "items.product",
          foreignField: "_id",
          as: "product",
        },
      },
      {
        $unwind: {
          path: "$product",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $lookup: {
          from: Category.collection.name,
          localField: "product.category",
          foreignField: "_id",
          as: "category",
        },
      },
      {
        $unwind: {
          path: "$category",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $group: {
          _id: { $ifNull: ["$category.name", "Uncategorized"] },
          units: { $sum: "$items.quantity" },
        },
      },
      { $sort: { units: -1, _id: 1 } },
      {
        $project: {
          _id: 0,
          name: "$_id",
          units: 1,
        },
      },
    ]),
  ]);

  res.status(200).json({
    success: true,
    data: {
      totalOrders,
      pendingOrders,
      totalProducts,
      totalEarnings: totalEarnings[0]?.total ?? 0,
      ordersByCategory,
    },
  });
});
