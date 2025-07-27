const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const axios = require("axios");

const app = express();
const PORT = process.env.PORT || 3001;

// Base URL for rustscan.com API
const RUSTSCAN_API_BASE_URL = "https://rustscan.com";

// Default headers for rustscan.com API requests
const DEFAULT_HEADERS = {
  accept: "application/json, text/plain, */*",
  "accept-language": "en-US,en;q=0.8",
  "cache-control": "no-cache",
  "content-type": "application/json",
};

// Middleware setup
app.use(helmet());
app.use(cors());
app.use(morgan("combined"));
app.use(express.json());

// In-memory storage for caching scan results
const scans = new Map();
const recentScans = [];

// Helper function to validate Solana address format using base58 regex
function isValidSolanaAddress(address) {
  const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  return base58Regex.test(address);
}

// Helper function to update average score based on total percentage
function updateAverageScore(data) {
  if (
    data &&
    data.holders_info &&
    typeof data.holders_info.total_percentage === "number"
  ) {
    const additionalScore = data.holders_info.total_percentage / 10;
    const currentScore = data.average_score || 0;
    data.average_score = Math.min(100, currentScore + additionalScore);
  }
  return data;
}

// Helper function to make API requests to rustscan.com
async function makeRustScanRequest(
  method,
  endpoint,
  data = null,
  params = null
) {
  try {
    const config = {
      method,
      url: `${RUSTSCAN_API_BASE_URL}${endpoint}`,
      headers: DEFAULT_HEADERS,
    };

    if (data) {
      config.data = data;
    }

    if (params) {
      config.params = params;
    }

    const response = await axios(config);
    return response.data;
  } catch (error) {
    console.error(`Error making request to ${endpoint}:`, error);
    throw {
      status: error.response?.status || 500,
      error: {
        message:
          error.response?.data?.error?.message || "Internal server error",
        details: error.message,
      },
    };
  }
}

// API Routes

// 1. Validate Token Public Key
app.post("/app/api-validate-solana-token/", async (req, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({
        status: "error",
        error: {
          message: "Token Public Key is required",
        },
      });
    }

    const response = await makeRustScanRequest(
      "POST",
      "/app/api-validate-solana-token/",
      { token }
    );
    res.json(response);
  } catch (error) {
    console.error("Validation error:", error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: "Internal server error",
        details: error.message,
      },
    });
  }
});

// 2. Scan Token and Calculate Score
app.get("/app/api/v1/solana-scan/:tokenPublicKey", async (req, res) => {
  try {
    const { tokenPublicKey } = req.params;

    if (!isValidSolanaAddress(tokenPublicKey)) {
      return res.status(400).json({
        status: "error",
        error: {
          message: "Invalid Solana token public key",
        },
      });
    }

    // Check cache first
    const cachedScan = scans.get(tokenPublicKey);
    if (cachedScan) {
      if (cachedScan.data) {
        cachedScan.data = updateAverageScore(cachedScan.data);
      }
      return res.json(cachedScan);
    }

    const response = await makeRustScanRequest(
      "GET",
      `/app/api/v1/solana-scan/${tokenPublicKey}`
    );

    // Cache the result
    scans.set(tokenPublicKey, response);
    if (response.data?.scan_id) {
      scans.set(response.data.scan_id, response);
    }

    // Add to recent scans
    if (recentScans.length >= 100) {
      recentScans.pop();
    }
    recentScans.unshift(response.data);

    res.json(response);
  } catch (error) {
    console.error("Scan error:", error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: "Internal server error",
        details: error.message,
      },
    });
  }
});

// 3. Get Scan Details by ID
app.post("/app/api-get-solana-scan-details/", async (req, res) => {
  try {
    const { scan_id } = req.body;

    if (!scan_id) {
      return res.status(400).json({
        status: "error",
        error: {
          message: "Scan ID is required",
        },
      });
    }

    // Check cache first
    const cachedData = scans.get(scan_id);
    if (cachedData) {
      if (cachedData.data) {
        cachedData.data = updateAverageScore(cachedData.data);
      }
      return res.json(cachedData);
    }

    const response = await makeRustScanRequest(
      "POST",
      "/app/api-get-solana-scan-details/",
      { scan_id }
    );

    // Cache the result
    if (response.data?.scan_id) {
      scans.set(response.data.scan_id, response);
    }

    res.json(response);
  } catch (error) {
    console.error("Get scan details error:", error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: "Internal server error",
        details: error.message,
      },
    });
  }
});

// 4. Get Latest Scans with Rounded Average Scores
app.get("/app/api-latest-solana-scans/", async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = parseInt(req.query.per_page) || 6;

    // Try to get from rustscan.com first
    try {
      const response = await makeRustScanRequest(
        "GET",
        "/app/api-latest-solana-scans/",
        null,
        { page, per_page: perPage }
      );

      // Round average scores to integers
      if (response.data && Array.isArray(response.data)) {
        response.data = response.data.map((scan) => {
          if (scan && typeof scan.average_score === "number") {
            scan.average_score = Math.round(scan.average_score);
          }
          return scan;
        });
      }

      return res.json(response);
    } catch (error) {
      console.warn(
        "Failed to fetch latest scans from rustscan.com, using cached data:",
        error
      );
    }

    // Fallback to cached data with rounded scores
    const startIndex = (page - 1) * perPage;
    const endIndex = startIndex + perPage;

    const paginatedScans = recentScans
      .slice(startIndex, endIndex)
      .map((scan) => {
        const updatedScan = updateAverageScore({ ...scan });
        if (updatedScan && typeof updatedScan.average_score === "number") {
          updatedScan.average_score = Math.round(updatedScan.average_score);
        }
        return updatedScan;
      });

    res.json({
      status: "success",
      data: {
        scans: paginatedScans,
        pagination: {
          page,
          per_page: perPage,
          total: recentScans.length,
          total_pages: Math.ceil(recentScans.length / perPage),
        },
      },
    });
  } catch (error) {
    console.error("Get latest scans error:", error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: "Internal server error",
        details: error.message,
      },
    });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    status: "error",
    error: {
      message: "Something went wrong!",
      details: err.toString(),
    },
  });
});

// 404 handler
app.use("*", (req, res) => {
  res.status(404).json({
    status: "error",
    error: {
      message: "Endpoint not found",
    },
  });
});

// Start server and log available endpoints
app.listen(PORT, () => {
  console.log(`🚀 RustScan Backend Server running on port ${PORT}`);
  console.log(`🔍 API endpoints:`);
  console.log(`   POST /app/api-validate-solana-token/`);
  console.log(`   GET  /app/api/v1/solana-scan/:tokenPublicKey`);
  console.log(`   POST /app/api-get-solana-scan-details/`);
  console.log(`   GET  /app/api-latest-solana-scans/`);
});

module.exports = app;
