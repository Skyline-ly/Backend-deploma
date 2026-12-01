import cloudinary from "../config/cloudinary.js";
import asyncHandler from "express-async-handler";
export const deleteFromCloudinary = asyncHandler(async (publicId) => {
  try {
    const result = await cloudinary.uploader.destroy(publicId);
    return result;
  } catch (error) {
    throw new Error("Failed to delete image from Cloudinary");
  }
})