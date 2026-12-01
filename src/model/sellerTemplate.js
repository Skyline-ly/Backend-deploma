import mongoose from "mongoose";

const sellerTemplateSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      trim: true,
      default: "Official Seller Registration Form",
    },
    description: {
      type: String,
      trim: true,
      default:
        "Download this form, fill in your shop details, and upload a clear photo below.",
    },
    report: {
      url: { type: String, required: true },
      publicId: { type: String, required: true },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

sellerTemplateSchema.index({ isActive: 1, createdAt: -1 });

const SellerTemplate = mongoose.model("SellerTemplate", sellerTemplateSchema);
export default SellerTemplate;
