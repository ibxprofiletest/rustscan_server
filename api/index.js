const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3001;

// Base URL for rustscan.com API
const RUSTSCAN_API_BASE_URL = 'https://rustscan.com';

// Default headers for rustscan.com API requests
const DEFAULT_HEADERS = {
  'accept': 'application/json, text/plain, */*',
  'accept-language': 'en-US,en;q=0.8',
  'cache-control': 'no-cache',
  'content-type': 'application/json'
};

// Middleware
app.use(helmet());
app.use(cors());
app.use(morgan('combined'));
app.use(express.json());

// In-memory storage for caching
const scans = new Map();
const recentScans = [];

// Helper function to validate Solana address format
function isValidSolanaAddress(address) {
  const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  return base58Regex.test(address);
}

// Helper function to update average score
function updateAverageScore(data, forceRound = false) {
  if (!data) return data;
  
  try {
    const totalPercentage = data.holders_info?.total_percentage ?? 0;
    const currentScore = data.average_score ?? 0;
    // Only add additional score if it hasn't been added before
    if (!data._score_updated) {
      const additionalScore = totalPercentage / 10;
      data.average_score = Math.min(100, currentScore + additionalScore);
      data._score_updated = true;
    }
    
    // Round only if specifically requested
    if (forceRound) {
      data.average_score = Math.round(data.average_score);
    }
  } catch (error) {
    console.warn('Error updating average score:', error);
    // Keep existing score if available, otherwise set to 0
    if (typeof data.average_score === 'undefined') {
      data.average_score = 0;
    }
  }
  return data;
}

// Helper function to make API requests to rustscan.com with retry logic
async function makeRustScanRequest(method, endpoint, data = null, params = null) {
  const maxRetries = 3;
  const retryDelay = 5000; // 5 seconds
  let lastError = null;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const config = {
        method,
        url: `${RUSTSCAN_API_BASE_URL}${endpoint}`,
        headers: DEFAULT_HEADERS
      };

      if (data) {
        config.data = data;
      }

      if (params) {
        config.params = params;
      }

      const response = await axios(config);
      
      // Update average score in the response data without rounding
      if (response.data) {
        if (Array.isArray(response.data)) {
          response.data = response.data.map(item => updateAverageScore(item, false));
        } else if (Array.isArray(response.data.data)) {
          response.data.data = response.data.data.map(item => updateAverageScore(item, false));
        } else if (response.data.data) {
          response.data.data = updateAverageScore(response.data.data, false);
        }
      }
      
      return response.data;
    } catch (error) {
      lastError = error;
      
      // If we get a rate limit error, wait for the specified time
      if (error.response?.status === 429) {
        const retryAfter = parseInt(error.response.headers['retry-after']) || 13;
        await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
        continue;
      }
      
      // For other errors, wait for retryDelay
      if (attempt < maxRetries - 1) {
        await new Promise(resolve => setTimeout(resolve, retryDelay));
        continue;
      }
      
      throw {
        status: lastError.response?.status || 500,
        error: {
          message: lastError.response?.data?.error?.message || 'Internal server error',
          details: lastError.message
        }
      };
    }
  }
}

// API Routes

// 1. Validate Token Public Key
app.post('/app/api-validate-solana-token/', async (req, res) => {
  try {
    const { token } = req.body;
    
    if (!token) {
      return res.status(400).json({
        status: "error",
        error: {
          message: 'Token Public Key is required'
        }
      });
    }

    const response = await makeRustScanRequest('POST', '/app/api-validate-solana-token/', { token });
    res.json(response);
  } catch (error) {
    console.error('Validation error:', error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: 'Internal server error',
        details: error.message
      }
    });
  }
});

// 2. Scan Token
app.get('/app/api/v1/solana-scan/:tokenPublicKey', async (req, res) => {
  try {
    const { tokenPublicKey } = req.params;
    
    if (!isValidSolanaAddress(tokenPublicKey)) {
      return res.status(400).json({
        status: "error",
        error: {
          message: 'Invalid Solana token public key'
        }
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

    const response = await makeRustScanRequest('GET', `/app/api/v1/solana-scan/${tokenPublicKey}`);
    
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
    console.error('Scan error:', error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: 'Internal server error',
        details: error.message
      }
    });
  }
});

// 3. Get Scan Details
app.post('/app/api-get-solana-scan-details/', async (req, res) => {
  try {
    const { scan_id } = req.body;
    
    if (!scan_id) {
      return res.status(400).json({
        status: "error",
        error: {
          message: 'Scan ID is required'
        }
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

    const response = await makeRustScanRequest('POST', '/app/api-get-solana-scan-details/', { scan_id });
    
    // Cache the result
    if (response.data?.scan_id) {
      scans.set(response.data.scan_id, response);
    }

    res.json(response);
  } catch (error) {
    console.error('Get scan details error:', error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: 'Internal server error',
        details: error.message
      }
    });
  }
});

// 4. Get Latest Scans
app.get('/app/api-latest-solana-scans/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const perPage = parseInt(req.query.per_page) || 6;

    let response;
    try {
      // Always try to get fresh data from rustscan.com
      response = await makeRustScanRequest('GET', '/app/api-latest-solana-scans/', null, { page, per_page: perPage });
      
      if (response.data && Array.isArray(response.data)) {
        // First update scores for all scans in the initial response
        response.data = response.data.map(scan => {
          if (!scan) return { average_score: 0 };
          return updateAverageScore({ ...scan }, true);
        });
        
        // Then process scans in sequence to get detailed data
        const updatedScans = [];
        for (const scan of response.data) {
          try {
            if (!scan) {
              updatedScans.push({ average_score: 0 });
              continue;
            }
            
            let updatedScan = { ...scan };
            
            if (scan.token_address) {
              try {
                const detailedScan = await makeRustScanRequest('GET', `/app/api/v1/solana-scan/${scan.token_address}`);
                if (detailedScan?.data) {
                  updatedScan = updateAverageScore({
                    ...updatedScan,
                    ...detailedScan.data,
                    token_address: scan.token_address
                  }, true);
                }
              } catch (detailError) {
                console.warn(`Failed to fetch detailed data for token ${scan?.token_address}:`, detailError);
                // Keep using the already score-updated scan data
              }
            }
            
            // Update cache
            if (updatedScan.scan_id) {
              scans.set(updatedScan.scan_id, {
                data: updatedScan,
                timestamp: Date.now()
              });
            }
            
            // Update recent scans
            const existingIndex = recentScans.findIndex(s => 
              s.scan_id === updatedScan.scan_id || 
              s.token_address === updatedScan.token_address
            );
            
            if (existingIndex !== -1) {
              recentScans[existingIndex] = updatedScan;
            } else {
              if (recentScans.length >= 100) {
                recentScans.pop();
              }
              recentScans.unshift(updatedScan);
            }
            
            updatedScans.push(updatedScan);
          } catch (error) {
            console.warn(`Failed to process scan for token ${scan?.token_address}:`, error);
            // Even in case of error, make sure to use the already score-updated scan
            updatedScans.push(scan);
          }
        }
        
        response.data = updatedScans;
      }
      
      return res.json(response);
    } catch (error) {
      console.warn('Failed to fetch latest scans from rustscan.com:', error);
      
      // Use cached data as fallback
      const startIndex = (page - 1) * perPage;
      const endIndex = startIndex + perPage;
      
      const paginatedScans = recentScans
        .slice(startIndex, endIndex)
        .map(scan => updateAverageScore({ ...scan }, true));
      
      return res.json({
        status: "success",
        data: paginatedScans,
        page: {
          count: recentScans.length,
          total_pages: Math.ceil(recentScans.length / perPage),
          per_page: perPage
        }
      });
    }
  } catch (error) {
    console.error('Get latest scans error:', error);
    res.status(error.status || 500).json({
      status: "error",
      error: error.error || {
        message: 'Internal server error',
        details: error.message
      }
    });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    status: "error",
    error: {
      message: 'Something went wrong!',
      details: err.toString()
    }
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    status: "error",
    error: {
      message: 'Endpoint not found'
    }
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 RustScan Backend Server running on port ${PORT}`);
  console.log(`🔍 API endpoints:`);
  console.log(`   POST /app/api-validate-solana-token/`);
  console.log(`   GET  /app/api/v1/solana-scan/:tokenPublicKey`);
  console.log(`   POST /app/api-get-solana-scan-details/`);
  console.log(`   GET  /app/api-latest-solana-scans/`);
});

module.exports = app;