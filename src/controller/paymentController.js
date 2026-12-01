import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import axios from "axios";
import Order from "../model/order.js";
import Product from "../model/product.js";
import Cart from "../model/cart.js";
import { BakongKHQR, khqrData, IndividualInfo } from "bakong-khqr";
import { buildDateRange } from "../util/query.js";


const isValidId = (id) => mongoose.isValidObjectId(id);

export const generateKhqrPayment = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  if (!isValidId(orderId)) {
    return res.status(400).json({ success: false, message: "Invalid order ID" });
  }

  const order = await Order.findOne({ _id: orderId, user: req.user.id });
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  if (order.status === "Cancelled") {
    return res.status(400).json({
      success: false,
      message: "This order has been cancelled",
    });
  }

  if (order.payment.status === "paid") {
    return res.status(400).json({
      success: false,
      message: "Order is already paid",
    });
  }

  if (
    order.qrCode &&
    order.qrMd5 &&
    order.qrExpiration &&
    Date.now() < new Date(order.qrExpiration).getTime()
  ) {
    return res.status(200).json({
      success: true,
      message: "Active KHQR retrieved",
      data: {
        orderId: order._id,
        orderNo: order.orderNo,
        qrCode: order.qrCode,
        qrMd5: order.qrMd5,
        qrExpiration: order.qrExpiration,
        totalAmount: order.totalAmount,
        currency: "USD",
      },
    });
  }

  const expirationTimestamp = Date.now() + 3 * 60 * 1000;
  const optionalData = {
    currency: khqrData.currency.usd,
    amount: parseFloat(order.totalAmount),
    expirationTimestamp,
  };

  const individualInfo = new IndividualInfo(
    process.env.BAKONG_ACCOUNT_USERNAME,
    process.env.BAKONG_ACCOUNT_NAME,
    "PHNOM PENH",
    optionalData
  );

  const KHQR = new BakongKHQR();
  const qrData = KHQR.generateIndividual(individualInfo);

  if (!qrData?.data?.qr) {
    return res.status(500).json({
      success: false,
      message: "KHQR generation failed",
    });
  }

  order.qrCode = qrData.data.qr;
  order.qrMd5 = qrData.data.md5;
  order.qrExpiration = expirationTimestamp;
  order.payment.reference = qrData.data.md5;
  order.payment.toAccount = process.env.BAKONG_ACCOUNT_USERNAME || "";
  order.payment.status = "pending";
  await order.save();

  res.status(200).json({
    success: true,
    message: "KHQR generated",
    data: {
      orderId: order._id,
      orderNo: order.orderNo,
      qrCode: order.qrCode,
      qrMd5: order.qrMd5,
      qrExpiration: order.qrExpiration,
      totalAmount: order.totalAmount,
      currency: "USD",
    },
  });
});

export const checkKhqrPayment = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  if (!isValidId(orderId)) {
    return res.status(400).json({ success: false, message: "Invalid order ID" });
  }

  const order = await Order.findOne({ _id: orderId, user: req.user.id });
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  if (order.payment.status === "paid") {
    return res.status(200).json({
      success: true,
      paymentStatus: "paid",
      message: "Payment already confirmed",
      data: {
        orderId: order._id,
        paidAt: order.paidAt,
        status: order.status,
      },
    });
  }

  if (!order.qrMd5) {
    return res.status(400).json({
      success: false,
      message: "Missing QR MD5 on order. Please generate KHQR again.",
    });
  }

  if (
    order.qrExpiration &&
    Date.now() > new Date(order.qrExpiration).getTime()
  ) {
    order.payment.status = "expired";
    await order.save();

    return res.status(400).json({
      success: false,
      message: "QR code has expired",
    });
  }

  if (
    !process.env.BAKONG_PROD_BASE_API_URL ||
    !process.env.BAKONG_ACCESS_TOKEN
  ) {
    return res.status(400).json({
      success: false,
      message: "Missing Bakong environment variables",
    });
  }

  let data;
  try {
    const checkUrl = `${process.env.BAKONG_PROD_BASE_API_URL}/check_transaction_by_md5`;
    console.log("Calling Bakong URL:", checkUrl);

    const response = await axios.post(
      checkUrl,
      { md5: order.qrMd5 },
      {
        headers: {
          Authorization: `Bearer ${process.env.BAKONG_ACCESS_TOKEN}`,
        },
      }
    );
    data = response.data;
    console.log("Bakong check MD5:", order.qrMd5, JSON.stringify(data));
  } catch (err) {
    const providerStatus = err.response?.status;
    const message =
      providerStatus === 403
        ? "Bakong rejected the verification request. Check that the access token is valid for the configured Bakong API environment."
        : err.response?.data?.responseMessage ||
          "Failed to verify payment with Bakong";

    return res.status(502).json({
      success: false,
      message,
      providerStatus,
    });
  }

  if (typeof data !== "object" || data === null || !("responseCode" in data)) {
    return res.status(502).json({
      success: false,
      message:
        "Invalid non-JSON response from Bakong API. Verify BAKONG_PROD_BASE_API_URL ends with /v1.",
    });
  }

  if (data.responseCode !== 0 || !data.data?.hash) {
    return res.status(200).json({
      success: true,
      paymentStatus: "pending",
      message: "Waiting for payment",
    });
  }

  if (Number(data.data.amount) < Number(order.totalAmount)) {
    return res.status(400).json({
      success: false,
      message: "Paid amount does not match order amount",
    });
  }

  for (const item of order.items) {
    const product = await Product.findById(item.product);
    const variant = product?.variants.id(item.variant);
    if (!product || !variant || variant.stock < item.quantity) {
      return res.status(400).json({
        success: false,
        message: `Insufficient stock for ${item.name}`,
      });
    }
    variant.stock -= item.quantity;
    await product.save();
  }

  const paidAt = new Date();
  const fromAcc = data.data.fromAccountId || "";
  order.payment.status = "paid";
  order.payment.fromAccount = fromAcc;
  order.payment.toAccount =
    data.data.toAccountId ||
    order.payment.toAccount ||
    process.env.BAKONG_ACCOUNT_USERNAME ||
    "";
  order.payment.payerAccount = fromAcc;
  order.payment.transactionId = data.data.hash;
  order.payment.providerResponse = data.data;
  order.payment.paidAt = paidAt;
  order.paidAt = paidAt;
  order.status = "Paid";
  await order.save();

  await Cart.updateOne({ user: req.user.id }, { $set: { items: [] } });

  res.status(200).json({
    success: true,
    paymentStatus: "paid",
    message: "Online payment completed",
    data: {
      orderId: order._id,
      transactionId: data.data.hash,
      paidAt: order.paidAt,
      status: order.status,
    },
  });
});
export const getAllPaymentsAdmin = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter["payment.status"] = req.query.status;
  if (req.query.payoutStatus) filter.payoutStatus = req.query.payoutStatus;

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );
  if (error) {
    return res.status(400).json({ success: false, message: error });
  }
  if (range) {
    filter.$or = [
      { paidAt: range },
      { paidAt: null, createdAt: range },
    ];
  }

  const orders = await Order.find(filter)
    .select(
      "orderNo user seller totalAmount status payment deliveryProof payoutStatus payoutPaidAt paidAt createdAt"
    )
    .populate("user", "username email")
    .populate("seller", "username email sellerBankInfo")
    .sort("-createdAt");

  res.status(200).json({ success: true, data: orders });
});

export const markCustomerRefunded = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.orderId);
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  if (order.payment.status !== "refund_pending") {
    return res.status(400).json({
      success: false,
      message: "This order is not awaiting a customer refund",
    });
  }

  order.payment.status = "refunded";
  order.payment.refundedAt = new Date();
  await order.save();

  res.status(200).json({
    success: true,
    message: "Customer refund marked as completed",
    data: order,
  });
});

export const markSellerPaid = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.orderId);
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  if (order.status !== "Completed" || order.payoutStatus !== "ready_for_payout") {
    return res.status(400).json({
      success: false,
      message: "Order must be Completed with delivery proof before payout",
    });
  }

  order.payoutStatus = "paid";
  order.payoutPaidAt = new Date();
  await order.save();

  res.status(200).json({
    success: true,
    message: "Seller payout marked as paid",
    data: order,
  });
});
