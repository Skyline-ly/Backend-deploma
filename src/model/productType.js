import mongoose from "mongoose";

const productTypeAttributeSchema = new mongoose.Schema(
  {
    attribute: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Attributes",
      required: true,
    },
    isRequired: {
      type: Boolean,
      default: false,
    },
    isVariant: {
      type: Boolean,
      default: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { _id: false }
);

const productTypeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    image: {
      url: String,
      publicId: String,
    },
    attributes: [productTypeAttributeSchema],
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


productTypeSchema.index(
  { category: 1, slug: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: null },
  }
);

const ProductType = mongoose.model("ProductType", productTypeSchema);
export default ProductType;