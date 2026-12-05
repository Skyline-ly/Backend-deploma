import asyncHandler from "express-async-handler";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import SellerApplication from "../model/sellerApplication.js";
import SellerTemplate from "../model/sellerTemplate.js";
import User from "../model/user.js";
import Product from "../model/product.js";
import { deleteFromCloudinary } from "../service/deleteFromCloudinary.js";
import buildQuery, { buildDateRange, isAllowedSort } from "../util/query.js";


export const getSellerTemplate = asyncHandler(async (req, res) => {
  const template = await SellerTemplate.findOne({ isActive: true }).sort(
    "-createdAt"
  );
  res.status(200).json({
    success: true,
    data: template || null,
  });
});

export const upsertSellerTemplate = asyncHandler(async (req, res) => {
  const { title, description } = req.body;

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Seller report image is required",
    });
  }

  const report = {
    url: req.file.path,
    publicId: req.file.filename,
  };

  const existing = await SellerTemplate.findOne({ isActive: true });
  if (existing) {
    if (existing.report?.publicId) {
      await deleteFromCloudinary(existing.report.publicId);
    }
    await SellerTemplate.deleteMany({});
  }

  const created = await SellerTemplate.create({
    title: title?.trim() || "Official Seller Registration Form",
    description:
      description?.trim() ||
      "Download this form, fill in your shop details, and upload a clear photo below.",
    report,
    isActive: true,
  });

  res.status(201).json({
    success: true,
    message: "Seller form template uploaded successfully",
    data: created,
  });
});

export const deleteSellerTemplate = asyncHandler(async (req, res) => {
  const existing = await SellerTemplate.findOne({ isActive: true });
  if (!existing) {
    return res.status(404).json({
      success: false,
      message: "No active template found",
    });
  }

  if (existing.report?.publicId) {
    await deleteFromCloudinary(existing.report.publicId);
  }

  await SellerTemplate.deleteMany({});

  res.status(200).json({
    success: true,
    message: "Seller form template deleted",
  });
});



export const sellerApply = asyncHandler(async (req, res) => {
  const {
    businessName,
    businessAddress,
    businessProvince,
    businessPhone,
    bankName,
    accountNumber,
    accountName,
  } = req.body;

  const requiredTextFields = [
    businessName,
    businessAddress,
    businessProvince,
    businessPhone,
    bankName,
    accountNumber,
    accountName,
  ];

  if (
    requiredTextFields.some(
      (value) => typeof value !== "string" || !value.trim()
    )
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Business name, address, province, phone, bank name, account number, and account name are required",
    });
  }

  if (
    !/^\d+$/.test(businessPhone.trim()) ||
    !/^\d+$/.test(accountNumber.trim())
  ) {
    return res.status(400).json({
      success: false,
      message: "Business phone and bank account number must contain digits only",
    });
  }

  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Seller report image is required",
    });
  }

  const user = await User.findById(req.user.id);
  if (!user) {
    return res.status(404).json({ success: false, message: "User not found" });
  }
  if (user.role !== "customer") {
    return res.status(400).json({
      success: false,
      message: "Only customers can apply to become sellers",
    });
  }
  if (user.sellerStatus === "pending") {
    return res.status(400).json({
      success: false,
      message: "Your application is already pending",
    });
  }
  if (user.sellerStatus === "suspended") {
    return res.status(403).json({
      success: false,
      message: "Your seller account is suspended",
    });
  }
  if (user.sellerStatus === "approved") {
    return res.status(400).json({
      success: false,
      message: "You are already an approved seller",
    });
  }

  const report = {
    url: req.file.path,
    publicId: req.file.filename,
  };

  const sellerApplication = await SellerApplication.create({
    user: user._id,
    report,
    businessName: businessName.trim(),
    businessAddress: businessAddress.trim(),
    businessProvince: businessProvince.trim(),
    businessPhone: businessPhone.trim(),
    bankName: bankName.trim(),
    accountNumber: accountNumber.trim(),
    accountName: accountName.trim(),
    status: "pending",
  });

  user.sellerStatus = "pending";
  user.sellerBankInfo = {
    bankName: bankName.trim(),
    accountNumber: accountNumber.trim(),
    accountName: accountName.trim(),
  };
  await user.save();

  res.status(201).json({
    success: true,
    message: "Seller application submitted successfully",
    data: sellerApplication,
  });
});

export const updateSellerBankInfo = asyncHandler(async (req, res) => {
  const { bankName, accountNumber, accountName } = req.body;

  if (!bankName?.trim() || !accountNumber?.trim() || !accountName?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Bank name, account number, and account holder name are required",
    });
  }

  const user = await User.findById(req.user.id);
  if (!user || user.role !== "seller") {
    return res.status(403).json({
      success: false,
      message: "Only approved sellers can update payout bank info",
    });
  }

  user.sellerBankInfo = {
    bankName: bankName.trim(),
    accountNumber: accountNumber.trim(),
    accountName: accountName.trim(),
  };
  await user.save();

  res.status(200).json({
    success: true,
    message: "Payout bank account updated",
    data: user.sellerBankInfo,
  });
});


export const approveSellerApplication = asyncHandler(async (req, res) => {
  const application = await SellerApplication.findOne({
    _id: req.params.id,
    status: "pending",
  });

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "No pending application found",
    });
  }

  const user = await User.findById(application.user);
  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  user.role = "seller";
  user.sellerStatus = "approved";

  application.status = "approved";
  application.reviewedBy = req.user.id;
  application.reviewedAt = new Date();
  application.reason = null;

  await user.save();
  await application.save();

  res.status(200).json({
    success: true,
    message: "Application approved. User is now a seller.",
    data: {
      userId: user._id,
      role: user.role,
      sellerStatus: user.sellerStatus,
      applicationId: application._id,
      applicationStatus: application.status,
    },
  });
});

export const rejectSellerApplication = asyncHandler(async (req, res) => {
  const { reason } = req.body;

  if (!reason?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Reject reason is required",
    });
  }

  const application = await SellerApplication.findOne({
    _id: req.params.id,
    status: "pending",
  });

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "No pending application found",
    });
  }

  const user = await User.findById(application.user);
  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  application.status = "rejected";
  application.reviewedBy = req.user.id;
  application.reviewedAt = new Date();
  application.reason = reason.trim();

  user.sellerStatus = "rejected";

  await user.save();
  await application.save();

  res.status(200).json({
    success: true,
    message: "Application rejected",
    data: {
      applicationId: application._id,
      applicationStatus: application.status,
      sellerStatus: user.sellerStatus,
    },
  });
});

export const unrejectSellerApplication = asyncHandler(async (req, res) => {
  const application = await SellerApplication.findOne({
    _id: req.params.id,
    status: "rejected",
  });

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "No rejected application found",
    });
  }

  const user = await User.findById(application.user);
  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  user.role = "customer";
  user.sellerStatus = "pending";

  application.status = "pending";
  application.reviewedBy = req.user.id;
  application.reviewedAt = new Date();
  application.reason = null;

  await user.save();
  await application.save();

  res.status(200).json({
    success: true,
    message: "Application un-rejected and moved back to pending review",
    data: {
      userId: user._id,
      role: user.role,
      sellerStatus: user.sellerStatus,
      applicationId: application._id,
      applicationStatus: application.status,
    },
  });
});

export const suspendSellerApplication = asyncHandler(async (req, res) => {
  const { reason } = req.body;

  if (!reason?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Suspend reason is required",
    });
  }

  const application = await SellerApplication.findOne({
    _id: req.params.id,
    status: "approved",
  });

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "No approved application found",
    });
  }

  const user = await User.findById(application.user);
  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  user.role = "customer";
  user.sellerStatus = "suspended";

  application.status = "suspended";
  application.reviewedBy = req.user.id;
  application.reviewedAt = new Date();
  application.reason = reason.trim();

  await user.save();
  await application.save();

  await Product.updateMany(
    { seller: user._id, deletedAt: null },
    { $set: { isActive: false } }
  );

  res.status(200).json({
    success: true,
    message: "Seller suspended and all products hidden from storefront",
    data: {
      userId: user._id,
      role: user.role,
      sellerStatus: user.sellerStatus,
      applicationId: application._id,
      applicationStatus: application.status,
    },
  });
});

export const unsuspendSellerApplication = asyncHandler(async (req, res) => {
  const application = await SellerApplication.findOne({
    _id: req.params.id,
    status: "suspended",
  });

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "No suspended application found",
    });
  }

  const user = await User.findById(application.user);
  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  user.role = "seller";
  user.sellerStatus = "approved";

  application.status = "approved";
  application.reviewedBy = req.user.id;
  application.reviewedAt = new Date();
  application.reason = null;

  await user.save();
  await application.save();

  await Product.updateMany(
    {
      seller: user._id,
      deletedAt: null,
      status: { $in: ["approved", "published"] },
    },
    { $set: { isActive: true } }
  );

  res.status(200).json({
    success: true,
    message: "Seller unsuspended and approved products restored",
    data: {
      userId: user._id,
      role: user.role,
      sellerStatus: user.sellerStatus,
      applicationId: application._id,
      applicationStatus: application.status,
    },
  });
});

export const getAllUser = asyncHandler(async (req, res) => {
  if (!isAllowedSort(req.query.sort, ["username", "email", "createdAt"])) {
    return res.status(400).json({
      success: false,
      message: "Sort must be username, email, or createdAt.",
    });
  }

  const { query: filter, sort, skip, limit, page } = buildQuery(req.query, {
    searchFields: ["username", "email"],
    filterFields: ["role", "sellerStatus"],
    allowedSortFields: ["username", "email", "createdAt"],
    defaultSort: "-createdAt",
  });

  const { range, error } = buildDateRange(
    req.query.startDate,
    req.query.endDate
  );

  if (error) {
    return res.status(400).json({ success: false, message: error });
  }

  if (range) filter.createdAt = range;

  const [users, total] = await Promise.all([
    User.find(filter)
      .select("-password")
      .populate({
        path: "sellerApplications",
        options: { sort: { createdAt: -1 } },
      })
      .sort(sort)
      .skip(skip)
      .limit(limit),
    User.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    message: "Users fetched successfully",
    data: {
      users,
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
    },
  });
});

export const getSellerApplicationById = asyncHandler(async (req, res) => {
  const application = await SellerApplication.findById(req.params.id)
    .populate("user", "username email phone role sellerStatus")
    .populate("reviewedBy", "username email");

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "Seller application not found",
    });
  }

  res.status(200).json({
    success: true,
    data: application,
  });
});

export const getMyProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select("-password");

  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  return res.status(200).json({
    success: true,
    data: user,
  });
});

export const getPublicSellerProfile = asyncHandler(async (req, res) => {
  const { sellerId } = req.params;

  if (!mongoose.isValidObjectId(sellerId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid seller ID",
    });
  }

  const seller = await User.findOne({
    _id: sellerId,
    role: "seller",
    sellerStatus: "approved",
  })
    .select("username avatar.url createdAt")
    .lean();

  if (!seller) {
    return res.status(404).json({
      success: false,
      message: "Seller not found",
    });
  }

  const [application, totalProducts] = await Promise.all([
    SellerApplication.findOne({
      user: seller._id,
      status: "approved",
    })
      .sort("-createdAt")
      .select("businessName businessAddress businessProvince businessPhone")
      .lean(),
    Product.countDocuments({
      seller: seller._id,
      status: { $in: ["approved", "published"] },
      deletedAt: null,
      isActive: true,
    }),
  ]);

  res.status(200).json({
    success: true,
    data: {
      _id: seller._id,
      username: seller.username,
      avatarUrl: seller.avatar?.url || "",
      memberSince: seller.createdAt,
      shopName: application?.businessName || `${seller.username}'s Shop`,
      businessAddress: application?.businessAddress || "",
      businessProvince: application?.businessProvince || "",
      businessPhone: application?.businessPhone || "",
      totalProducts,
    },
  });
});

export const getMySellerApplication = asyncHandler(async (req, res) => {
  const application = await SellerApplication.findOne({
    user: req.user.id,
    status: "approved",
  })
    .sort("-createdAt")
    .select("businessAddress businessProvince businessName")
    .lean();

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "Approved seller application not found",
    });
  }

  res.status(200).json({ success: true, data: application });
});

export const updateMySellerLocation = asyncHandler(async (req, res) => {
  const { businessAddress, businessProvince } = req.body;
  if (!businessAddress?.trim() || !businessProvince?.trim()) {
    return res.status(400).json({
      success: false,
      message: "Shop address and province are required",
    });
  }

  const application = await SellerApplication.findOne({
    user: req.user.id,
    status: "approved",
  }).sort("-createdAt");

  if (!application) {
    return res.status(404).json({
      success: false,
      message: "Approved seller application not found",
    });
  }

  application.businessAddress = businessAddress.trim();
  application.businessProvince = businessProvince.trim();
  await application.save();

  res.status(200).json({
    success: true,
    message: "Shop address and province updated",
    data: {
      businessAddress: application.businessAddress,
      businessProvince: application.businessProvince,
    },
  });
});

export const updateMyProfile = asyncHandler(async (req, res) => {
  const { username, phone } = req.body;

  const user = await User.findById(req.user.id);

  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  if (username?.trim()) {
    const lower = username.trim().toLowerCase();
    const duplicate = await User.findOne({
      _id: { $ne: user._id },
      username: lower,
    });

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "Username is already taken",
      });
    }

    user.username = lower;
  }

  if (phone !== undefined) {
    user.phone = phone?.trim() || null;
  }

  await user.save();

  const safeUser = user.toObject();
  delete safeUser.password;

  res.status(200).json({
    success: true,
    message: "Profile updated successfully",
    data: safeUser,
  });
});

export const updateMyAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: "Please select an image file to upload",
    });
  }

  const user = await User.findById(req.user.id);

  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  if (user.avatar?.publicId) {
    await deleteFromCloudinary(user.avatar.publicId).catch(() => {});
  }

  user.avatar = {
    url: req.file.path,
    publicId: req.file.filename,
  };

  await user.save();

  res.status(200).json({
    success: true,
    message: "Profile image updated successfully",
    data: user.avatar,
  });
});

export const changeMyPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({
      success: false,
      message: "Current password and new password are required",
    });
  }

  if (String(newPassword).length < 6) {
    return res.status(400).json({
      success: false,
      message: "New password must be at least 6 characters",
    });
  }

  const user = await User.findById(req.user.id).select("+password");

  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  const isMatch = await bcrypt.compare(currentPassword, user.password);

  if (!isMatch) {
    return res.status(400).json({
      success: false,
      message: "Current password is incorrect",
    });
  }

  user.password = await bcrypt.hash(newPassword, 10);
  await user.save();

  res.status(200).json({
    success: true,
    message: "Password changed successfully",
  });
});

export const addAddress = asyncHandler(async (req, res) => {
  const { label, recipientName, phone, street, city, province, isDefault } =
    req.body;

  if (
    !recipientName?.trim() ||
    !phone?.trim() ||
    !street?.trim() ||
    !province?.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Recipient name, phone, address, and province are required",
    });
  }

  const user = await User.findById(req.user.id);

  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  const makeDefault = Boolean(isDefault) || user.addresses.length === 0;

  if (makeDefault) {
    user.addresses.forEach((a) => {
      a.isDefault = false;
    });
  }

  user.addresses.push({
    label: label?.trim() || "Home",
    recipientName: recipientName.trim(),
    phone: phone.trim(),
    street: street.trim(),
    city: "",
    province: province.trim(),
    isDefault: makeDefault,
  });

  await user.save();

  res.status(201).json({
    success: true,
    message: "Address added successfully",
    data: user.addresses,
  });
});

export const updateAddress = asyncHandler(async (req, res) => {
  const { label, recipientName, phone, street, city, province, isDefault } =
    req.body;

  const user = await User.findById(req.user.id);

  if (!user) {
    return res.status(404).json({ success: false, message: "User not found" });
  }

  const addr = user.addresses.id(req.params.addressId);

  if (!addr) {
    return res
      .status(404)
      .json({ success: false, message: "Address not found" });
  }

  if (label !== undefined) addr.label = label.trim() || "Home";

  if (recipientName !== undefined) {
    if (!recipientName.trim()) {
      return res
        .status(400)
        .json({ success: false, message: "Recipient name cannot be empty" });
    }
    addr.recipientName = recipientName.trim();
  }

  if (phone !== undefined) {
    if (!phone.trim()) {
      return res
        .status(400)
        .json({ success: false, message: "Phone cannot be empty" });
    }
    addr.phone = phone.trim();
  }

  if (street !== undefined) {
    if (!street.trim()) {
      return res
        .status(400)
        .json({ success: false, message: "Street cannot be empty" });
    }
    addr.street = street.trim();
  }

  if (province !== undefined) addr.province = province.trim();

  if (isDefault) {
    user.addresses.forEach((a) => {
      a.isDefault = false;
    });
    addr.isDefault = true;
  }

  await user.save();

  res.status(200).json({
    success: true,
    message: "Address updated successfully",
    data: user.addresses,
  });
});

export const setDefaultAddress = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);

  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  const addr = user.addresses.id(req.params.addressId);

  if (!addr) {
    return res.status(404).json({
      success: false,
      message: "Address not found",
    });
  }

  user.addresses.forEach((a) => {
    a.isDefault = false;
  });
  addr.isDefault = true;

  await user.save();

  res.status(200).json({
    success: true,
    message: "Default address updated",
    data: user.addresses,
  });
});

export const deleteAddress = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);

  if (!user) {
    return res.status(404).json({
      success: false,
      message: "User not found",
    });
  }

  const addr = user.addresses.id(req.params.addressId);

  if (!addr) {
    return res.status(404).json({
      success: false,
      message: "Address not found",
    });
  }

  const wasDefault = addr.isDefault;
  addr.deleteOne();

  if (wasDefault && user.addresses.length > 0) {
    user.addresses[0].isDefault = true;
  }

  await user.save();

  res.status(200).json({
    success: true,
    message: "Address deleted",
    data: user.addresses,
  });
});