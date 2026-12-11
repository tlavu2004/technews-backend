import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: String,
  retentionDays: { type: Number, default: 30 },
  history: [{ _id: false, previousDays: Number, retentionDays: Number, actorId: mongoose.Schema.Types.ObjectId, at: Date }],
});
export default mongoose.model('MediaSettings', schema);
