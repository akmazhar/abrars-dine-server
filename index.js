require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { MongoClient, ObjectId } = require("mongodb");

const app = express();
const PORT = process.env.PORT || 5000;

// ========================================
// CORS CONFIGURATION
// ========================================

const normalizeOrigin = (origin) => String(origin).trim().replace(/\/+$/, "");

const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  ...(process.env.FRONTEND_URL || "")
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean),
]);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(normalizeOrigin(origin))) {
        return callback(null, true);
      }

      return callback(new Error(`CORS blocked: ${origin}`));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json({ limit: "1mb" }));

// ========================================
// MONGODB CONFIGURATION
// ========================================

let client;
let dbConnectionPromise;
let db;

let dishCollection;
let sixcardCollection;
let myAddedFoodCollection;
let myOrderCollection;

async function connectDB() {
  if (
    db &&
    dishCollection &&
    sixcardCollection &&
    myAddedFoodCollection &&
    myOrderCollection
  ) {
    return db;
  }

  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI environment variable is missing.");
  }

  if (!dbConnectionPromise) {
    dbConnectionPromise = (async () => {
      try {
        if (!client) {
          client = new MongoClient(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 10000,
            maxPoolSize: 10,
          });
        }

        await client.connect();

        db = client.db("abrarsDine");

        dishCollection = db.collection("dish");
        sixcardCollection = db.collection("sixcard");
        myAddedFoodCollection = db.collection("myAddedFood");
        myOrderCollection = db.collection("myOrder");

        console.log("MongoDB Connected Successfully!");

        return db;
      } catch (error) {
        console.error("MongoDB Connection Error:", error.message);

        db = undefined;
        dishCollection = undefined;
        sixcardCollection = undefined;
        myAddedFoodCollection = undefined;
        myOrderCollection = undefined;

        if (client) {
          try {
            await client.close();
          } catch (closeError) {
            console.error("MongoDB Close Error:", closeError.message);
          }
        }

        client = undefined;

        throw error;
      }
    })().catch((error) => {
      dbConnectionPromise = null;
      throw error;
    });
  }

  await dbConnectionPromise;

  return db;
}

// ========================================
// HELPER FUNCTIONS
// ========================================

const isValidId = (id) =>
  typeof id === "string" && /^[a-fA-F0-9]{24}$/.test(id);

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isValidObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const sendError = (res, status, message) =>
  res.status(status).send({
    success: false,
    message,
  });

// ========================================
// HOME / HEALTH CHECK
// ========================================

app.get("/", (req, res) => {
  res.status(200).send("Abrar's Dine Server is Running!");
});

// ========================================
// DATABASE MIDDLEWARE
// ========================================

app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error("Database Middleware Error:", error.message);

    return sendError(
      res,
      503,
      "Database connection unavailable. Please try again later.",
    );
  }
});

// ========================================
// GET ALL FOOD
// ========================================

app.get("/allfood", async (req, res) => {
  try {
    const foods = await dishCollection.find().sort({ _id: -1 }).toArray();

    res.send(foods);
  } catch (error) {
    console.error("All Food Error:", error.message);
    sendError(res, 500, "Failed to load food items.");
  }
});

// ========================================
// GET FOOD BY ID OR CATEGORY
// ========================================

app.get("/allfood/:param", async (req, res) => {
  try {
    const { param } = req.params;

    if (isValidId(param)) {
      const food = await dishCollection.findOne({
        _id: new ObjectId(param),
      });

      if (!food) {
        return sendError(res, 404, "Food not found.");
      }

      return res.send(food);
    }

    const foods = await dishCollection
      .find({
        category: {
          $regex: escapeRegex(param),
          $options: "i",
        },
      })
      .sort({ _id: -1 })
      .toArray();

    res.send(foods);
  } catch (error) {
    console.error("Food Search Error:", error.message);
    sendError(res, 500, "Failed to load food.");
  }
});

// ========================================
// GET BANGLADESHI FOOD
// ========================================

app.get("/bangladeshi", async (req, res) => {
  try {
    const foods = await dishCollection
      .find({
        origin: {
          $regex: "Bangladesh",
          $options: "i",
        },
      })
      .sort({ _id: -1 })
      .toArray();

    res.send(foods);
  } catch (error) {
    console.error("Bangladeshi Food Error:", error.message);
    sendError(res, 500, "Failed to load Bangladeshi food.");
  }
});

// ========================================
// GET SIX CARDS
// ========================================

app.get("/sixcard", async (req, res) => {
  try {
    const cards = await sixcardCollection.find().toArray();

    res.send(cards);
  } catch (error) {
    console.error("Six Card Error:", error.message);
    sendError(res, 500, "Failed to load cards.");
  }
});

// ========================================
// ADD FOOD TO MAIN COLLECTION
// ========================================

app.post("/allfood", async (req, res) => {
  try {
    const food = req.body;

    if (!isValidObject(food) || Object.keys(food).length === 0) {
      return sendError(res, 400, "Valid food information is required.");
    }

    const result = await dishCollection.insertOne(food);

    res.status(201).send({
      success: true,
      message: "Food added successfully.",
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error("Add Food Error:", error.message);
    sendError(res, 500, "Failed to add food.");
  }
});

// ========================================
// ADD FOOD TO MY ADDED FOOD
// ========================================

app.post("/myAddedFood", async (req, res) => {
  try {
    const food = req.body;

    if (!isValidObject(food) || Object.keys(food).length === 0) {
      return sendError(res, 400, "Valid food information is required.");
    }

    const result = await myAddedFoodCollection.insertOne(food);

    res.status(201).send({
      success: true,
      message: "Food added successfully.",
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error("My Added Food POST Error:", error.message);
    sendError(res, 500, "Failed to add food.");
  }
});

// ========================================
// GET MY ADDED FOOD
// ========================================

app.get("/myAddedFood", async (req, res) => {
  try {
    const foods = await myAddedFoodCollection
      .find()
      .sort({ _id: -1 })
      .toArray();

    res.send(foods);
  } catch (error) {
    console.error("My Added Food GET Error:", error.message);
    sendError(res, 500, "Failed to load added foods.");
  }
});

// ========================================
// GET MY ADDED FOOD BY ID
// ========================================

app.get("/myAddedFood/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid food ID.");
    }

    const food = await myAddedFoodCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!food) {
      return sendError(res, 404, "Food not found.");
    }

    res.send(food);
  } catch (error) {
    console.error("My Added Food Details Error:", error.message);
    sendError(res, 500, "Failed to load food details.");
  }
});

// ========================================
// GET FOOD DETAILS FOR UPDATE
// ========================================

app.get("/updateFood/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid food ID.");
    }

    const food = await myAddedFoodCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!food) {
      return sendError(res, 404, "Food not found in My Added Food collection.");
    }

    res.send(food);
  } catch (error) {
    console.error("Update Food GET Error:", error.message);
    sendError(res, 500, "Failed to load food details.");
  }
});

// ========================================
// UPDATE MY ADDED FOOD
// ========================================

app.put("/updateFood/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid food ID.");
    }

    if (!isValidObject(body)) {
      return sendError(res, 400, "Valid update information is required.");
    }

    const { _id, ...updatedFood } = body;

    const allowedFields = [
      "name",
      "category",
      "price",
      "origin",
      "image",
      "description",
      "quantity",
      "email",
    ];

    const safeUpdate = {};

    allowedFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(updatedFood, field)) {
        safeUpdate[field] = updatedFood[field];
      }
    });

    if (Object.keys(safeUpdate).length === 0) {
      return sendError(res, 400, "No valid update fields provided.");
    }

    const result = await myAddedFoodCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: safeUpdate },
    );

    if (result.matchedCount === 0) {
      return sendError(res, 404, "Food not found.");
    }

    res.send({
      success: true,
      message: "Food updated successfully.",
      matchedCount: result.matchedCount,
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Update Food PUT Error:", error.message);
    sendError(res, 500, "Failed to update food.");
  }
});

// ========================================
// GET FOOD PURCHASE DETAILS
// ========================================

app.get("/foodPurchase/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid food ID.");
    }

    const food = await dishCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!food) {
      return sendError(res, 404, "Food not found.");
    }

    res.send(food);
  } catch (error) {
    console.error("Purchase GET Error:", error.message);
    sendError(res, 500, "Failed to load purchase details.");
  }
});

// ========================================
// PLACE FOOD ORDER
// ========================================

app.post("/foodPurchase/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const { quantity, buyingDate, buyerName, buyerEmail } = req.body || {};

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid food ID.");
    }

    const parsedQuantity = Number(quantity);

    if (
      !Number.isSafeInteger(parsedQuantity) ||
      parsedQuantity <= 0 ||
      typeof buyingDate !== "string" ||
      !buyingDate.trim() ||
      typeof buyerName !== "string" ||
      !buyerName.trim() ||
      typeof buyerEmail !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail.trim())
    ) {
      return sendError(res, 400, "Please provide valid purchase information.");
    }

    const food = await dishCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!food) {
      return sendError(res, 404, "Food not found.");
    }

    const order = {
      foodId: food._id.toString(),
      name: food.name,
      image: food.image,
      category: food.category,
      origin: food.origin,
      price: food.price,
      quantity: parsedQuantity,
      buyingDate: buyingDate.trim(),
      buyerName: buyerName.trim(),
      buyerEmail: buyerEmail.trim().toLowerCase(),
      createdAt: new Date(),
    };

    const result = await myOrderCollection.insertOne(order);

    res.status(201).send({
      success: true,
      message: "Purchase completed successfully.",
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error("Purchase POST Error:", error.message);
    sendError(res, 500, "Purchase failed.");
  }
});

// ========================================
// GET MY ORDERS
// ========================================

app.get("/myOrder", async (req, res) => {
  try {
    const buyerEmail = req.query.buyerEmail;

    const filter = buyerEmail
      ? {
          buyerEmail: {
            $regex: `^${escapeRegex(String(buyerEmail).trim())}$`,
            $options: "i",
          },
        }
      : {};

    const orders = await myOrderCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    res.send(orders);
  } catch (error) {
    console.error("My Order GET Error:", error.message);
    sendError(res, 500, "Failed to load orders.");
  }
});

// ========================================
// REPAIR OLD ORDER FOOD ID
// ========================================

app.patch("/myOrder/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { foodId } = req.body || {};

    if (!isValidId(id) || !isValidId(foodId)) {
      return sendError(res, 400, "Invalid order ID or food ID.");
    }

    const food = await dishCollection.findOne({
      _id: new ObjectId(foodId),
    });

    if (!food) {
      return sendError(res, 404, "Original food not found.");
    }

    const result = await myOrderCollection.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          foodId: food._id.toString(),
        },
      },
    );

    if (result.matchedCount === 0) {
      return sendError(res, 404, "Order not found.");
    }

    res.send({
      success: true,
      message: "Food ID saved successfully.",
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Repair Order Error:", error.message);
    sendError(res, 500, "Failed to update order.");
  }
});

// ========================================
// DELETE MY ORDER
// ========================================

app.delete("/myOrder/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return sendError(res, 400, "Invalid order ID.");
    }

    const result = await myOrderCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return sendError(res, 404, "Order not found.");
    }

    res.send({
      success: true,
      message: "Order deleted successfully.",
    });
  } catch (error) {
    console.error("Delete Order Error:", error.message);
    sendError(res, 500, "Failed to delete order.");
  }
});

// ========================================
// 404 ROUTE
// ========================================

app.use((req, res) => {
  sendError(res, 404, "API route not found.");
});

// ========================================
// GLOBAL ERROR HANDLER
// ========================================

app.use((error, req, res, next) => {
  console.error("Server Error:", error.message);

  if (res.headersSent) {
    return next(error);
  }

  if (error.message?.startsWith("CORS blocked:")) {
    return sendError(res, 403, "Access denied by CORS policy.");
  }

  if (error.type === "entity.too.large") {
    return sendError(res, 413, "Request body is too large.");
  }

  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return sendError(res, 400, "Invalid JSON request body.");
  }

  sendError(res, 500, "Internal server error.");
});

// ========================================
// LOCAL DEVELOPMENT SERVER
// ========================================

let server;

if (require.main === module) {
  connectDB()
    .then(() => {
      server = app.listen(PORT, () => {
        console.log(`Abrar's Dine server running at http://localhost:${PORT}`);
      });
    })
    .catch((error) => {
      console.error("Server Startup Error:", error.message);
      process.exitCode = 1;
    });

  // Graceful shutdown
  let isShuttingDown = false;

  const shutdown = async () => {
    if (isShuttingDown) return;

    isShuttingDown = true;

    console.log("Shutting down server...");

    try {
      if (server) {
        await new Promise((resolve) => {
          server.close(resolve);
        });
      }

      if (client) {
        await client.close();
        console.log("MongoDB connection closed.");
      }
    } catch (error) {
      console.error("Shutdown Error:", error.message);
      process.exitCode = 1;
    }
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

// ========================================
// VERCEL SERVERLESS EXPORT
// ========================================

module.exports = app;
