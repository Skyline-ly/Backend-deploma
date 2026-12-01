import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

export const connectDB = async () => {
    try {
        const mongoURI = process.env.MONGOOSE_URL;
  if(!mongoURI){
    throw new Error("MONGOOSE_URL is not defined in the environment variables");
  }

   await mongoose.connect(mongoURI)
   console.log("db connect successfully")
        
    } catch (error) {
        console.error('db connect fail')
        process.exit(1)
        
    }
  


}