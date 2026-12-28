import mongoose from "mongoose";

const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  slug: { type: String, required: true, unique: true },
  attachmentVersion: { type: Number, select: false },
  isActive: { type: Boolean, default: true }
});

const Category = mongoose.model("Category", categorySchema);

export default Category;