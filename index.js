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
      // Allow requests without an Origin header (e.g. server-to-server).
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

let dishCollection;
let sixcardCollection;
let myAddedFoodCollection;
let myOrderCollection;

async function connectDB() {
  // Reuse the existing database connection.
  if (
    dishCollection &&
    sixcardCollection &&
    myAddedFoodCollection &&
    myOrderCollection
  ) {
    return;
  }

  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error("MONGODB_URI environment variable is missing");
  }

  // Prevent multiple simultaneous connection attempts.
  if (!dbConnectionPromise) {
    dbConnectionPromise = (async () => {
      try {
        if (!client) {
          client = new MongoClient(uri, {
            serverSelectionTimeoutMS: 10000,
          });
        }

        await client.connect();

        const database = client.db("abrarsDine");

        dishCollection = database.collection("dish");
        sixcardCollection = database.collection("sixcard");
        myAddedFoodCollection = database.collection("myAddedFood");
        myOrderCollection = database.collection("myOrder");

        console.log("MongoDB Connected Successfully!");
      } catch (error) {
        dishCollection = undefined;
        sixcardCollection = undefined;
        myAddedFoodCollection = undefined;
        myOrderCollection = undefined;

        if (client) {
          try {
            await client.close();
          } catch (closeError) {
            console.error("MongoDB close error:", closeError.message);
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
}

// ========================================
// HELPER FUNCTIONS
// ========================================

const isValidId = (id) =>
  typeof id === "string" && /^[a-fA-F0-9]{24}$/.test(id);

const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ========================================
// HOME / HEALTH CHECK ROUTE
// ========================================

app.get("/", (req, res) => {
  res.status(200).send("Abrar's Dine Server is Running!");
});

// ========================================
// DATABASE CONNECTION MIDDLEWARE
// ========================================

app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error("MongoDB connection error:", error.message);

    if (!res.headersSent) {
      res.status(503).send({
        success: false,
        message: "Database connection unavailable. Please try again later.",
      });
    }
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
    console.error("All food error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load food items",
    });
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
        return res.status(404).send({
          success: false,
          message: "Food not found",
        });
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
      .toArray();

    res.send(foods);
  } catch (error) {
    console.error("Food search error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load food",
    });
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
      .toArray();

    res.send(foods);
  } catch (error) {
    console.error("Bangladeshi food error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load Bangladeshi food",
    });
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
    console.error("Six card error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load cards",
    });
  }
});

// ========================================
// ADD FOOD TO MAIN DISH COLLECTION
// ========================================

app.post("/allfood", async (req, res) => {
  try {
    const food = req.body;

    if (
      !food ||
      typeof food !== "object" ||
      Array.isArray(food) ||
      Object.keys(food).length === 0
    ) {
      return res.status(400).send({
        success: false,
        message: "Food information is required",
      });
    }

    const result = await dishCollection.insertOne(food);

    res.status(201).send({
      success: true,
      message: "Food added successfully",
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error("Add food error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to add food",
    });
  }
});

// ========================================
// ADD FOOD TO MY ADDED FOOD COLLECTION
// ========================================

app.post("/myAddedFood", async (req, res) => {
  try {
    const food = req.body;

    if (
      !food ||
      typeof food !== "object" ||
      Array.isArray(food) ||
      Object.keys(food).length === 0
    ) {
      return res.status(400).send({
        success: false,
        message: "Food information is required",
      });
    }

    const result = await myAddedFoodCollection.insertOne(food);

    res.status(201).send({
      success: true,
      message: "Food added successfully",
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error("My added food POST error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to add food",
    });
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
    console.error("My added food GET error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load added foods",
    });
  }
});

// ========================================
// GET FOOD DETAILS FOR UPDATE
// ========================================

app.get("/updateFood/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid food ID",
      });
    }

    const food = await myAddedFoodCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!food) {
      return res.status(404).send({
        success: false,
        message: "Food not found in My Added Food collection",
      });
    }

    res.send(food);
  } catch (error) {
    console.error("Update food GET error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load food details",
    });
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
      return res.status(400).send({
        success: false,
        message: "Invalid food ID",
      });
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).send({
        success: false,
        message: "Valid update information is required",
      });
    }

    const { _id, ...updatedFood } = body;

    if (Object.keys(updatedFood).length === 0) {
      return res.status(400).send({
        success: false,
        message: "Update information is required",
      });
    }

    const result = await myAddedFoodCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updatedFood },
    );

    if (result.matchedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Food not found",
      });
    }

    res.send({
      success: true,
      message: "Food updated successfully",
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Update food PUT error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to update food",
    });
  }
});

// ========================================
// GET FOOD PURCHASE DETAILS
// ========================================

app.get("/foodPurchase/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid food ID",
      });
    }

    const food = await dishCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!food) {
      return res.status(404).send({
        success: false,
        message: "Food not found",
      });
    }

    res.send(food);
  } catch (error) {
    console.error("Purchase GET error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load purchase details",
    });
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
      return res.status(400).send({
        success: false,
        message: "Invalid food ID",
      });
    }

    if (
      !Number.isInteger(Number(quantity)) ||
      Number(quantity) <= 0 ||
      !buyingDate ||
      !buyerName ||
      !buyerEmail
    ) {
      return res.status(400).send({
        success: false,
        message: "Please provide all required purchase information",
      });
    }

    const food = await dishCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!food) {
      return res.status(404).send({
        success: false,
        message: "Food not found",
      });
    }

    const order = {
      foodId: food._id.toString(),
      name: food.name,
      image: food.image,
      category: food.category,
      origin: food.origin,
      price: food.price,
      quantity: Number(quantity),
      buyingDate,
      buyerName: String(buyerName).trim(),
      buyerEmail: String(buyerEmail).toLowerCase().trim(),
      createdAt: new Date(),
    };

    const result = await myOrderCollection.insertOne(order);

    res.status(201).send({
      success: true,
      message: "Purchase completed successfully",
      insertedId: result.insertedId,
    });
  } catch (error) {
    console.error("Purchase POST error:", error.message);

    res.status(500).send({
      success: false,
      message: "Purchase failed",
    });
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
    console.error("My order GET error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to load orders",
    });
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
      return res.status(400).send({
        success: false,
        message: "Invalid order ID or food ID",
      });
    }

    const food = await dishCollection.findOne({
      _id: new ObjectId(foodId),
    });

    if (!food) {
      return res.status(404).send({
        success: false,
        message: "Original food not found",
      });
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
      return res.status(404).send({
        success: false,
        message: "Order not found",
      });
    }

    res.send({
      success: true,
      message: "Food ID saved successfully",
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    console.error("Repair order error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to update order",
    });
  }
});

// ========================================
// DELETE MY ORDER
// ========================================

app.delete("/myOrder/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid order ID",
      });
    }

    const result = await myOrderCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Order not found",
      });
    }

    res.send({
      success: true,
      message: "Order deleted successfully",
    });
  } catch (error) {
    console.error("Delete order error:", error.message);

    res.status(500).send({
      success: false,
      message: "Failed to delete order",
    });
  }
});

// ========================================
// 404 - ROUTE NOT FOUND
// ========================================

app.use((req, res) => {
  res.status(404).send({
    success: false,
    message: "API route not found",
  });
});

// ========================================
// GLOBAL ERROR HANDLER
// ========================================

app.use((error, req, res, next) => {
  console.error("Server error:", error.message);

  if (res.headersSent) {
    return next(error);
  }

  if (error.message?.startsWith("CORS blocked:")) {
    return res.status(403).send({
      success: false,
      message: "Access denied by CORS policy",
    });
  }

  if (error.type === "entity.too.large") {
    return res.status(413).send({
      success: false,
      message: "Request body is too large",
    });
  }

  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return res.status(400).send({
      success: false,
      message: "Invalid JSON request body",
    });
  }

  res.status(500).send({
    success: false,
    message: "Internal server error",
  });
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
      console.error("Server startup error:", error.message);
      process.exitCode = 1;
    });

  // ========================================
  // GRACEFUL SHUTDOWN
  // ========================================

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
      console.error("Shutdown error:", error.message);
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
