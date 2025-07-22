# RustScan Backend API Server

A Node.js/Express backend server that provides API endpoints for the RustScan frontend application.

## Features

- **Solana Token Validation**: Validates Solana token addresses
- **Token Scanning**: Initiates security scans for Solana tokens
- **Scan Details**: Retrieves detailed scan results
- **Recent Scans**: Provides paginated list of recent scans
- **CORS Support**: Configured for frontend integration
- **Security**: Helmet.js for security headers
- **Logging**: Morgan for HTTP request logging

## API Endpoints

### 1. Validate Token Public Key
```
POST /app/api-validate-solana-token/
Content-Type: application/json

Request Body:
{
  "token": "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof"
}

Response:
{
  "success": true,
  "data": {
    "token_valid": true
  }
}
```

### 2. Scan Token
```
GET /app/api/v1/solana-scan/:tokenPublicKey

Response:
{
  "success": true,
  "data": {
    "scan_id": "944a308e28b26787",
    "token_address": "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof",
    "token_name": "Token rndrizK",
    "token_symbol": "TKNrndr",
    "average_score": 85,
    "severity": "MEDIUM",
    "issue_count": {
      "critical": 0,
      "high": 2,
      "medium": 3,
      "low": 5,
      "info": 8
    },
    "scan_init_time": "2024-01-15T10:30:00.000Z",
    "metadata": {
      "token_name": "Token rndrizK",
      "token_symbol": "TKNrndr",
      "token_address": "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof",
      "token_standard": "SPL",
      "mint_supply": "1000000000",
      "mint_decimals": 9,
      "mint_public_key": "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof"
    }
  }
}
```

### 3. Get Scan Details
```
POST /app/api-get-solana-scan-details/
Content-Type: application/json

Request Body:
{
  "scan_id": "944a308e28b26787"
}

Response:
{
  "success": true,
  "data": {
    // Same structure as scan response
  }
}
```

### 4. Get Latest Scans
```
GET /app/api-latest-solana-scans/?page=1&per_page=6

Response:
{
  "success": true,
  "data": {
    "scans": [
      // Array of scan objects
    ],
    "pagination": {
      "page": 1,
      "per_page": 6,
      "total": 25,
      "total_pages": 5
    }
  }
}
```

### 5. Health Check
```
GET /health

Response:
{
  "status": "OK",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "uptime": 3600
}
```

## Installation

1. Navigate to the server directory:
```bash
cd server
```

2. Install dependencies:
```bash
npm install
```

3. Start the server:
```bash
npm start
```

For development with auto-restart:
```bash
npm run dev
```

## Environment Variables

- `PORT`: Server port (default: 3001)

## Development

The server runs on port 3001 by default and is configured to work with the frontend proxy setting.

### Mock Data

This server generates mock data for demonstration purposes. In production, you would:

1. Connect to a real database (PostgreSQL, MongoDB, etc.)
2. Integrate with actual Solana blockchain APIs
3. Implement real security scanning logic
4. Add authentication and authorization
5. Add rate limiting and caching

### Solana Address Validation

The server includes basic Solana address validation using regex patterns. For production use, consider using the `@solana/web3.js` library for more robust validation.

## Security Considerations

- CORS is enabled for frontend integration
- Helmet.js provides security headers
- Input validation on all endpoints
- Error handling with proper HTTP status codes

## Production Deployment

For production deployment:

1. Set up environment variables
2. Use a process manager like PM2
3. Set up reverse proxy (nginx)
4. Configure SSL/TLS
5. Set up monitoring and logging
6. Implement proper database integration
7. Add authentication and rate limiting 