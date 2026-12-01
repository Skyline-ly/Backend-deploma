import mongoose from "mongoose";

const orderItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    variant: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    sku: {
      type: String,
      trim: true,
      default: "",
    },
    combinationKey: {
      type: String,
      trim: true,
      default: "",
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    total: {
      type: Number,
      required: true,
      min: 0,
    },
    image: {
      url: { type: String, default: "" },
      publicId: { type: String, default: "" },
    },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    method: {
      type: String,
      enum: ["khqr"],
      required: true,
      default: "khqr",
    },
    status: {
      type: String,
      enum: [
        "pending",
        "paid",
        "failed",
        "expired",
        "refund_pending",
        "refunded",
      ],
      default: "pending",
    },
    fromAccount: {
      type: String,
      trim: true,
      default: "",
    },
    toAccount: {
      type: String,
      trim: true,
      default: "",
    },
    payerAccount: {
      type: String,
      default: "",
    },
    reference: {
      type: String,
      default: null,
    },
    transactionId: {
      type: String,
      default: null,
    },
    providerResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    refundedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNo: {
      type: String,
      unique: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    items: {
      type: [orderItemSchema],
      required: true,
      default: [],
      validate: [(v) => v.length > 0, "At least one item is required"],
    },
    shippingAddress: {
      label: { type: String, default: "" },
      recipientName: { type: String, required: true, trim: true },
      phone: { type: String, required: true, trim: true },
      street: { type: String, required: true, trim: true },
      city: { type: String, trim: true, default: "" },
      province: { type: String, required: true, trim: true },
    },
    deliveryCompany: {
      companyId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "DeliveryCompany",
        required: true,
      },
      name: { type: String, required: true },
      fee: { type: Number, required: true, min: 0 },
      estimatedDays: { type: String, default: "" },
    },
    trackingCode: {
      type: String,
      trim: true,
      default: "",
    },
    note: {
      type: String,
      trim: true,
      default: "",
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    shippingFee: {
      type: Number,
      default: 0,
      min: 0,
    },
    tax: {
      type: Number,
      default: 0,
      min: 0,
    },
    discount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: [
        "Pending",
        "Paid",
        "Confirmed",
        "Processing",
        "Ready for Pickup",
        "Picked Up",
        "Completed",
        "Cancelled",
      ],
      default: "Pending",
      index: true,
    },
    payment: {
      type: paymentSchema,
      default: () => ({ method: "khqr" }),
    },
    deliveryProof: {
      url: { type: String, default: "" },
      publicId: { type: String, default: "" },
    },
    payoutStatus: {
      type: String,
      enum: ["not_ready", "ready_for_payout", "paid"],
      default: "not_ready",
    },
    payoutPaidAt: {
      type: Date,
      default: null,
    },
    qrCode: {
      type: String,
      default: null,
    },
    qrMd5: {
      type: String,
      default: null,
      index: true,
    },
    qrExpiration: {
      type: Date,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

orderSchema.pre("save", function () {
  if (!this.orderNo) {
    this.orderNo = `ORD-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  }
});

const Order = mongoose.model("Order", orderSchema);
export default Order;