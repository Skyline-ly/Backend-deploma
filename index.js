
import express from "express";
import http from "http";
import { Server } from "socket.io";
import dotenv from "dotenv";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";

import { connectDB } from "./src/config/dbconnect.js";
import authRoute from "./src/route/authRoute.js";
import userRoute from "./src/route/userRoute.js";
import categoryRoute from "./src/route/categoryRoute.js";
import attributeRoute from "./src/route/attributeRoute.js";
import productTypeRoute from "./src/route/productTypeRoute.js";
import productRoute from "./src/route/productRoute.js";
import cartRoute from "./src/route/cartRoute.js";
import deliveryRoute from "./src/route/deliveryRoute.js";
import brandRoute from "./src/route/brandRoute.js";
import orderRoute from "./src/route/orderRoute.js";
import paymentRoute from "./src/route/paymentRoute.js";
import chatRoute from "./src/route/chatRoute.js";
import dashboardRoute from "./src/route/dashBoardRoute.js";
import wishlistRoute from "./src/route/wishlistRoute.js";



dotenv.config();

const app = express();
const server = http.createServer(app);
app.use(helmet());
const PORT = process.env.PORT || 5000;

const allowedOrigins = [
  ...(process.env.CLIENT_URL || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean),
  "http://localhost:5173",
];


app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);


app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());


app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "API is runningf",
  });
});


app.use("/api/auth", authRoute);
app.use("/api/user", userRoute);
app.use("/api/category", categoryRoute);
app.use("/api/attribute", attributeRoute);
app.use("/api/product-type", productTypeRoute);
app.use("/api/product", productRoute);
app.use("/api/cart", cartRoute);
app.use("/api/delivery", deliveryRoute);
app.use("/api/brand", brandRoute);
app.use("/api/order", orderRoute);
app.use("/api/payment", paymentRoute);
app.use("/api/chat", chatRoute);
app.use("/api/dashboard", dashboardRoute);
app.use('/api/wishlist',wishlistRoute)


app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
  });
});


app.use((err, req, res, next) => {
  console.error("Server error:", err);

  if (res.headersSent) {
    return next(err);
  }

  res.status(err.status || 500).json({
    success: false,
    message:
      process.env.NODE_ENV === "production"
        ? "Internal server error"
        : err.message,
  });
});

// Socket.IO
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

app.set("io", io);

io.on("connection", (socket) => {
  console.log("Socket connected:", socket.id);

  socket.on("join_conversation", (conversationId) => {
    if (
      typeof conversationId === "string" &&
      conversationId.trim().length > 0
    ) {
      socket.join(`conversation_${conversationId}`);
    }
  });

  socket.on("leave_conversation", (conversationId) => {
    if (
      typeof conversationId === "string" &&
      conversationId.trim().length > 0
    ) {
      socket.leave(`conversation_${conversationId}`);
    }
  });

  socket.on("disconnect", () => {
    console.log("Socket disconnected:", socket.id);
  });
});


const startServer = async () => {
  try {
    await connectDB();

    server.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Database connection failed:", error);
    process.exit(1);
  }
};

startServer();
