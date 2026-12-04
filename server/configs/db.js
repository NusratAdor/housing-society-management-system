import mongoose from "mongoose";

const connectDB = async () => {
  if (mongoose.connection.readyState >= 1) {
    console.log(" Using existing MongoDB connection");
    return;
  }

  const dbName = process.env.MONGODB_DB_NAME || "housing_society";

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("Missing environment variable: MONGODB_URI");
    }
    // dbName as an option (not glued onto the URI): works whether the Atlas
    // URI has "?retryWrites=true&w=majority", a trailing "/", or neither.
    await mongoose.connect(process.env.MONGODB_URI, { dbName });
    console.log(`✅ Database Connected Successfully (${dbName})`);
  } catch (error) {
    console.error("❌ DB Connection Error:", error.message);
    throw error;
  }
};

export default connectDB;