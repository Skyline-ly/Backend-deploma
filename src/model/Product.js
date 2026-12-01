import mongoose from "mongoose";

const imageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: String,
  },
  { _id: false }
);

const optionValueSchema = new mongoose.Schema(
  {
    value: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
    },
    image: imageSchema,
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { _id: true }
);

const optionSchema = new mongoose.Schema(
  {
    attribute: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Attributes",
      required: true,
    },
    values: [optionValueSchema],
  },
  { _id: false }
);

const variantSchema = new mongoose.Schema(
  {
    combination: [
      {
        attribute: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Attributes",
          required: true,
        },
        value: {
          type: String,
          required: true,
        },
        optionValueId: {
          type: mongoose.Schema.Types.ObjectId,
        },
      },
    ],
    combinationKey: {
      type: String,
      required: true,
    },
    sku: {
      type: String,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    compareAtPrice: {
      type: Number,
      min: 0,
    },
    stock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    image: imageSchema,
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { _id: true }
);

const specificationSchema = new mongoose.Schema(
  {
    label: {
      type: String,
      required: true,
      trim: true,
    },
    value: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { _id: false }
);

const pendingRevisionSchema = new mongoose.Schema(
  {
    name: String,
    description: String,
    brand: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Brand",
      default: null,
    },
    brandName: {
      type: String,
      trim: true,
      default: "",
    },
    specifications: [specificationSchema],
    options: [optionSchema],
    variants: [variantSchema],
    status: {
      type: String,
      enum: ["pending", "rejected"],
    },
    rejectionReason: String,
    submittedAt: Date,
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    productType: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ProductType",
      required: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
    },
    brand: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Brand",
      default: null,
    },
    brandName: {
      type: String,
      trim: true,
      default: "",
    },
    specifications: {
      type: [specificationSchema],
      default: [],
    },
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
    description: {
      type: String,
      default: "",
    },
    images: [imageSchema],

    hasVariants: {
      type: Boolean,
      default: false,
    },

    options: [optionSchema],
    variants: [variantSchema],

    status: {
      type: String,
      enum: ["draft", "pending", "approved", "rejected", "published", "archived"],
      default: "draft",
      index: true,
    },
    rejectionReason: String,
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,

    pendingRevision: {
      type: pendingRevisionSchema,
      default: null,
    },

    minPrice: Number,
    maxPrice: Number,
    totalStock: Number,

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

productSchema.index(
  { seller: 1, slug: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } }
);
productSchema.index({ seller: 1, status: 1 });
productSchema.index({ seller: 1, deletedAt: 1, createdAt: -1 });
productSchema.index({ status: 1, createdAt: -1 });
productSchema.index({ brand: 1, status: 1 });
productSchema.index({ "variants.combinationKey": 1 });
productSchema.index({ "pendingRevision.status": 1 });

productSchema.pre("save", function () {
  const active = (this.variants || []).filter((v) => v.isActive !== false);

  if (active.length) {
    this.minPrice = Math.min(...active.map((v) => v.price));
    this.maxPrice = Math.max(...active.map((v) => v.price));
    this.totalStock = active.reduce((sum, v) => sum + (v.stock || 0), 0);
  } else {
    this.minPrice = undefined;
    this.maxPrice = undefined;
    this.totalStock = 0;
  }
});

const Product = mongoose.model("Product", productSchema);
export default Product;
