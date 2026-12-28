import mongoose from "mongoose";
import { taxonomyKey } from '../../taxonomy/names.js';

const tagSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  slug: { type: String, required: true, unique: true },
  nameKey: { type: String, select: false },
  requiresPublication: { type: Boolean, default: false, select: false },
  attachmentVersion: { type: Number, select: false },
  isActive: { type: Boolean, default: true }
});

tagSchema.index({ nameKey: 1 }, { unique: true, sparse: true });
tagSchema.pre('validate', function () {
  if (this.isModified('name')) this.nameKey = taxonomyKey(this.name);
});

const Tag = mongoose.model("Tag", tagSchema);

export default Tag;