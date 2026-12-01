import mongoose from "mongoose";

const deliveryCompanySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    fee: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    estimatedDays: {
      type: String,
      trim: true,
      default: "1–2 days",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

const DeliveryCompany = mongoose.model("DeliveryCompany", deliveryCompanySchema);
export default DeliveryCompany;
